/**
 * The worker's pixel path. Same `renderUniform` the main thread uses, so a
 * photo framed here matches one framed by the module. JPEG encoding is separate.
 */
import type { Category } from "./types.ts";
import { renderUniform, uniformScale, type UniformFrame } from "./uniform-photo.ts";

export function frameUniform(data: Uint8ClampedArray, width: number, height: number, category: Category): UniformFrame {
  return renderUniform(data, width, height, uniformScale(category));
}
