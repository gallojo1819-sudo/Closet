import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { BodyPortal } from "@/components/closet/body-portal";
import { AccountChip } from "@/components/shell/account-chip";
import { TryOnGuide } from "@/components/shell/try-on-guide";
import { PhotoSourceInputs } from "@/components/ui/photo-source";
import { CHOOSE_PHOTOS_LABEL, TAKE_PHOTO_LABEL } from "@/lib/camera";
import { useAccount } from "@/lib/cloud/account";
import { compressRefBackup, putImage, refImageKey } from "@/lib/images";
import { refPhotoLabel, TRYON_PHOTO_BUTTON, TRYON_PHOTO_TITLE } from "@/lib/ref-photo-label";
import { useCloset } from "@/lib/store";
import { acceptTryOnFile, acceptTryOnRgba, rgbaFromCanvas } from "@/lib/tryon/encode";
import { useImageSrc } from "@/lib/use-image";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Today" },
  { to: "/closet", label: "Closet" },
  { to: "/add", label: "Add" },
  { to: "/lookbook", label: "Lookbook" },
  { to: "/pack", label: "Pack" },
  { to: "/week", label: "Week" },
];

const REF_KEY = refImageKey();
const SAVE_ERR = "Could not save that photo.";

const TIPS = ["Plain wall", "Even light", "Fitted clothes", "Front-facing"];

const refDialogOpeners = new Set<(open: boolean) => void>();

/** Open the try-on photo sheet from Today (or anywhere TopBar is mounted). */
export function openRefPhotoDialog() {
  for (const setOpen of refDialogOpeners) setOpen(true);
}

function imageFile(file: File | undefined | null): file is File {
  if (!file) return false;
  return !file.type || file.type.startsWith("image/");
}

function firstImageFile(files: FileList | null | undefined): File | undefined {
  return [...(files ?? [])].find(imageFile);
}

function imageFromClipboard(e: ClipboardEvent): File | undefined {
  const fromList = firstImageFile(e.clipboardData?.files);
  if (fromList) return fromList;
  for (const item of e.clipboardData?.items ?? []) {
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
}

/** The try-on photo sheet. Exported for the picker test; TopBar is the only mount. */
export function RefPhotoDialog({ onClose }: { onClose: () => void }) {
  const refPhoto = useCloset((s) => s.refPhoto);
  const setRefPhoto = useCloset((s) => s.setRefPhoto);
  const src = useImageSrc(refPhoto);
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<string | null>(null);
  const shown = justSaved || src;

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setLive(false);
  }, []);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (justSaved) URL.revokeObjectURL(justSaved);
    };
  }, [justSaved]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!live || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
  }, [live]);

  const saveBlob = useCallback(
    async (blob: Blob) => {
      const backup = await compressRefBackup(blob);
      await putImage(REF_KEY, blob);
      setRefPhoto(REF_KEY, backup);
      setJustSaved((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      stopCamera();
    },
    [setRefPhoto, stopCamera],
  );

  const onFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (!imageFile(file)) {
        setError(SAVE_ERR);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const prepared = await acceptTryOnFile(file);
        if (!prepared.ok) {
          setError(prepared.fix);
          return;
        }
        await saveBlob(prepared.blob);
      } catch {
        setError(SAVE_ERR);
      } finally {
        setBusy(false);
      }
    },
    [saveBlob],
  );

  const startCamera = useCallback(async () => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      camRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1536 }, height: { ideal: 2048 } },
      });
      streamRef.current = stream;
      setLive(true);
    } catch {
      camRef.current?.click();
    }
  }, []);

  const captureFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth < 2) {
      setError(SAVE_ERR);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(video, 0, 0);
      const rgba = rgbaFromCanvas(canvas);
      if (!rgba) throw new Error("rgba");
      const prepared = await acceptTryOnRgba(rgba);
      if (!prepared.ok) {
        setError(prepared.fix);
        return;
      }
      await saveBlob(prepared.blob);
    } catch {
      setError(SAVE_ERR);
    } finally {
      setBusy(false);
    }
  }, [saveBlob]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromClipboard(e);
      if (!file) return;
      e.preventDefault();
      void onFile(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onFile]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40"
        aria-label="Close"
        onClick={onClose}
      />
      <div
        className="relative z-10 w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper border border-hairline p-5"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void onFile(firstImageFile(e.dataTransfer.files));
        }}
      >
        <p className="micro text-ink-soft">Try-on</p>
        <h2 className="mt-1 font-editorial text-2xl tracking-tight">{TRYON_PHOTO_TITLE}</h2>
        <p className="mt-2 text-sm text-ink-soft">
          Full body, front-facing, against a plain wall in even light, in fitted
          clothes. It never leaves this browser.
        </p>
        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 micro text-ink-soft">
          {TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
        <div className="relative mt-4 w-full aspect-[3/4] max-h-[42dvh] border border-hairline overflow-hidden bg-paper-deep">
          {live ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          ) : shown ? (
            <img
              src={shown}
              alt="Your try-on photo"
              className="h-full w-full object-cover"
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => libRef.current?.click()}
              className="h-full w-full text-sm text-ink-soft"
            >
              Drop or paste a full-body photo
            </button>
          )}
          {(live || !shown) && <TryOnGuide />}
        </div>
        {(live || !shown) && (
          <p className="mt-2 text-center micro text-ink-soft">
            Head near the top. Feet near the bottom. Arms slightly away.
          </p>
        )}
        {error && <p className="mt-3 micro text-accent">{error}</p>}
        <p className="mt-5 micro text-ink-soft">{refPhotoLabel({ busy, shown })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {live ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void captureFrame()}
              className="h-10 bg-accent px-4 text-sm text-paper disabled:opacity-40"
            >
              Capture
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void startCamera()}
              className="h-10 bg-accent px-4 text-sm text-paper disabled:opacity-40"
            >
              {TAKE_PHOTO_LABEL}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => libRef.current?.click()}
            className="h-10 border border-hairline px-4 text-sm text-ink disabled:opacity-40"
          >
            {CHOOSE_PHOTOS_LABEL}
          </button>
          {live && (
            <button
              type="button"
              onClick={stopCamera}
              className="h-10 border border-hairline px-4 text-sm text-ink-soft"
            >
              Cancel
            </button>
          )}
          {refPhoto && (
            <button
              type="button"
              onClick={() => {
                setRefPhoto(null);
                setJustSaved((prev) => {
                  if (prev) URL.revokeObjectURL(prev);
                  return null;
                });
              }}
              className="h-10 border border-hairline px-4 text-sm text-ink-soft"
            >
              Remove
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-10 border border-hairline px-4 text-sm text-ink-soft"
          >
            Close
          </button>
        </div>
        <PhotoSourceInputs camRef={camRef} libRef={libRef} onFile={(file) => void onFile(file)} />
      </div>
    </div>
  );
}

export function TopBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const garments = useCloset((s) => s.garments);
  const count = garments.filter((g) => !g.archived).length;
  const sample = garments.some((g) => g.demo);
  const loadSample = useCloset((s) => s.loadSample);
  const emptyCloset = useCloset((s) => s.emptyCloset);
  const refPhoto = useCloset((s) => s.refPhoto);
  const account = useAccount();
  const [refOpen, setRefOpen] = useState(false);

  useEffect(() => {
    refDialogOpeners.add(setRefOpen);
    return () => {
      refDialogOpeners.delete(setRefOpen);
    };
  }, []);

  return (
    <header className="fixed top-0 inset-x-0 z-40 border-b h-12 md:h-16 bg-paper text-ink border-hairline">
      <div className="mx-auto flex h-full max-w-6xl items-center gap-4 px-4 md:px-6">
        <Link
          to="/"
          className="font-editorial text-lg tracking-tight md:text-xl"
        >
          Closet
        </Link>
        <nav className="hidden md:flex items-center gap-5 ml-6 micro text-ink-soft">
          {NAV.map((item) => {
            const active =
              item.to === "/"
                ? pathname === "/"
                : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "transition-opacity",
                  active ? "text-ink" : "hover:opacity-80",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <AccountChip night={false} count={count} />
          {!(account.configured && account.user) && (
            <span className="micro hidden sm:inline text-ink-soft">
              {count} pieces
            </span>
          )}
          <button
            type="button"
            onClick={() => setRefOpen(true)}
            title={refPhoto ? "Try-on photo set" : "Set your try-on photo"}
            className={cn(
              "micro shrink-0 border px-2 py-1",
              "border-hairline text-ink-soft",
              !refPhoto && "border-dashed",
            )}
          >
            {TRYON_PHOTO_BUTTON}
          </button>
          {sample ? (
            <button
              type="button"
              onClick={() => {
                if (confirm("Remove the sample rack? Your photos stay if you’ve added any.")) {
                  emptyCloset({ sample: true });
                }
              }}
              className="micro opacity-60 hover:opacity-100 text-ink-soft"
            >
              Clear sample
            </button>
          ) : count === 0 && !account.user ? (
            <button
              type="button"
              onClick={() => loadSample()}
              className="micro opacity-60 hover:opacity-100 text-ink-soft"
            >
              Sample rack
            </button>
          ) : null}
        </div>
      </div>
      {refOpen && (
        <BodyPortal>
          <RefPhotoDialog onClose={() => setRefOpen(false)} />
        </BodyPortal>
      )}
    </header>
  );
}
