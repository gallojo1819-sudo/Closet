/**
 * U-2-Netp segmentation off the main thread. `@huggingface/transformers` is
 * loaded only here, and only on the first job. Model and WASM files are
 * same-origin under `/models/u2netp/`. Remote Hugging Face fetches stay off.
 */

const MODEL_ROOT = "/models/u2netp/";
const MODEL_URL = `${MODEL_ROOT}onnx/model.onnx`;
const CACHE_NAME = "closet-u2netp-v1";
const SIZE = 320;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

type Job = {
  id: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
};

type OrtTensor = {
  data: ArrayLike<number>;
  dims: number[];
};

type Session = {
  run: (feeds: Record<string, unknown>) => Promise<Record<string, OrtTensor>>;
};

type OrtModule = {
  env: { wasm?: { wasmPaths?: string | Record<string, string>; proxy?: boolean } };
  InferenceSession: {
    create: (bytes: Uint8Array, opts?: { executionProviders?: string[] }) => Promise<Session>;
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
};

const scope = globalThis as unknown as {
  addEventListener(type: "message", fn: (event: MessageEvent<Job>) => void): void;
  postMessage(data: unknown, transfer?: Transferable[]): void;
};

let sessionPromise: Promise<{ session: Session; ort: OrtModule; loadMs: number }> | null = null;
let fetchWrapped = false;
const origFetch = fetch.bind(globalThis);

function assetUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function cachedResponse(url: string): Promise<Response> {
  if (typeof caches !== "undefined") {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) return hit;
    const res = await origFetch(url);
    if (!res.ok) throw new Error(`model ${res.status}`);
    await cache.put(url, res.clone());
    return res;
  }
  const res = await origFetch(url);
  if (!res.ok) throw new Error(`model ${res.status}`);
  return res;
}

function wrapModelFetch(): void {
  if (fetchWrapped || typeof fetch !== "function") return;
  fetchWrapped = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = assetUrl(input);
    if (url.includes("/models/u2netp/")) {
      try {
        return await cachedResponse(url);
      } catch {
        return origFetch(input, init);
      }
    }
    return origFetch(input, init);
  }) as typeof fetch;
}

function wasmPaths(suffix: "" | ".asyncify" | ".jsep"): { mjs: string; wasm: string } {
  return {
    mjs: `${MODEL_ROOT}ort-wasm-simd-threaded${suffix}.mjs`,
    wasm: `${MODEL_ROOT}ort-wasm-simd-threaded${suffix}.wasm`,
  };
}

/**
 * Vite refuses to import a file that lives under /public (`?import` → 500).
 * The glue stays same-origin under /models/u2netp/; the worker hands ORT a
 * blob URL of those bytes so the dynamic import never hits that rule.
 */
async function resolvedWasmPaths(suffix: "" | ".asyncify" | ".jsep"): Promise<{ mjs: string; wasm: string }> {
  const paths = wasmPaths(suffix);
  const glue = await cachedResponse(paths.mjs);
  const blob = URL.createObjectURL(new Blob([await glue.text()], { type: "text/javascript" }));
  return { mjs: blob, wasm: paths.wasm };
}

async function loadSession() {
  const t0 = Date.now();
  wrapModelFetch();
  const tf = await import("@huggingface/transformers");
  tf.env.allowRemoteModels = false;
  tf.env.allowLocalModels = true;
  tf.env.localModelPath = MODEL_ROOT;
  tf.env.useBrowserCache = true;
  tf.env.useWasmCache = true;

  const gpu = Boolean((globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu);
  const suffix: "" | ".asyncify" | ".jsep" = gpu ? ".jsep" : ".asyncify";
  const paths = await resolvedWasmPaths(suffix);
  const tfWasm = tf.env.backends.onnx as { wasm?: { wasmPaths?: string | Record<string, string>; proxy?: boolean } };
  if (tfWasm.wasm) {
    tfWasm.wasm.proxy = false;
    tfWasm.wasm.wasmPaths = paths;
  }

  const ort = (await import("onnxruntime-web/webgpu")) as unknown as OrtModule;
  if (ort.env.wasm) {
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = paths;
  }

  const bytes = new Uint8Array(await (await cachedResponse(MODEL_URL)).arrayBuffer());
  const providers: string[] = [];
  if (gpu) providers.push("webgpu");
  providers.push("wasm");
  let session: Session;
  try {
    session = await ort.InferenceSession.create(bytes, { executionProviders: providers });
  } catch {
    if (ort.env.wasm) ort.env.wasm.wasmPaths = await resolvedWasmPaths(".asyncify");
    session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
  }
  return { session, ort, loadMs: Date.now() - t0 };
}

function ensureSession() {
  if (!sessionPromise) {
    sessionPromise = loadSession().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

function preprocess(pixels: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(3 * SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const sy = Math.min(height - 1, Math.round(((y + 0.5) * height) / SIZE - 0.5));
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.min(width - 1, Math.round(((x + 0.5) * width) / SIZE - 0.5));
      const i = (sy * width + sx) * 4;
      const di = y * SIZE + x;
      out[di] = (pixels[i]! / 255 - MEAN[0]) / STD[0];
      out[SIZE * SIZE + di] = (pixels[i + 1]! / 255 - MEAN[1]) / STD[1];
      out[2 * SIZE * SIZE + di] = (pixels[i + 2]! / 255 - MEAN[2]) / STD[2];
    }
  }
  return out;
}

function firstOutput(outputs: Record<string, OrtTensor>): ArrayLike<number> {
  const keys = Object.keys(outputs);
  const preferred = keys.find((k) => k === "1959") ?? keys[0];
  if (!preferred) throw new Error("no mask");
  return outputs[preferred]!.data;
}

function resizeMask(src: ArrayLike<number>, width: number, height: number): Uint8Array {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < src.length; i++) {
    const v = Number(src[i]);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min || 1;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(SIZE - 1, Math.max(0, ((y + 0.5) * SIZE) / height - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(SIZE - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(SIZE - 1, Math.max(0, ((x + 0.5) * SIZE) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(SIZE - 1, x0 + 1);
      const fx = sx - x0;
      const v00 = (Number(src[y0 * SIZE + x0]) - min) / span;
      const v10 = (Number(src[y0 * SIZE + x1]) - min) / span;
      const v01 = (Number(src[y1 * SIZE + x0]) - min) / span;
      const v11 = (Number(src[y1 * SIZE + x1]) - min) / span;
      const v = v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
      mask[y * width + x] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  return mask;
}

scope.addEventListener("message", (event) => {
  const job = event.data;
  void (async () => {
    try {
      const loaded = await ensureSession();
      const t1 = Date.now();
      const input = preprocess(job.pixels, job.width, job.height);
      const tensor = new loaded.ort.Tensor("float32", input, [1, 3, SIZE, SIZE]);
      const outputs = await loaded.session.run({ "input.1": tensor });
      const mask = resizeMask(firstOutput(outputs), job.width, job.height);
      scope.postMessage(
        {
          id: job.id,
          ok: true,
          mask,
          width: job.width,
          height: job.height,
          loadMs: loaded.loadMs,
          inferMs: Date.now() - t1,
        },
        [mask.buffer],
      );
    } catch (err) {
      scope.postMessage({
        id: job.id,
        ok: false,
        error: err instanceof Error ? err.message : "segment",
      });
    }
  })();
});
