/**
 * The worker's pixel path. Same `renderUniform` the main thread uses, so a
 * photo framed here matches one framed by the module. The display encode is
 * one pass: WebP at 0.9 where the browser can, otherwise JPEG at 0.92.
 */
import type { Category } from "./types.ts";
import { OUT_H, OUT_W, renderUniform, uniformScale, type UniformFrame } from "./uniform-photo.ts";

export const DISPLAY_WEBP_QUALITY = 0.9;
export const DISPLAY_JPEG_QUALITY = 0.92;

export type FrameSize = { width?: number; height?: number; separate?: boolean };

export function frameUniform(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  category: Category,
  frame?: FrameSize,
): UniformFrame {
  return renderUniform(
    data,
    width,
    height,
    uniformScale(category),
    frame?.width ?? OUT_W,
    frame?.height ?? OUT_H,
    frame?.separate ? { separate: true } : undefined,
  );
}
