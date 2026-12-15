import { useCallback, useEffect, useRef } from "react";
import { requestCutout, requestThumb } from "@/lib/cloud/blobs";
import { isCloudSrc } from "@/lib/cloud/src";
import { backupPhotos } from "@/lib/cloud/sync";
import { derivedCategory } from "@/lib/garment-category";
import { coverChoiceOf } from "@/lib/clean-up";
import { imageKey, isIdbKey } from "@/lib/images";
import { useHasRender } from "@/lib/use-has-render";
import { coverBytesKnown, coverHashOf, hasCleanCover } from "@/lib/plate";
import { noteGarmentCoverBytes } from "@/lib/plate-pass";
import { useCoverByteRev } from "@/lib/use-clean-cover";
import { useImageSrc } from "@/lib/use-image";
import { uniformPlateKey, useElementBox, useNearViewport, useUniformPhoto, wantsFullPlate } from "@/lib/use-uniform-photo";
import type { Category, Garment } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A same-origin or remote photo the tile can paint when no thumb blob exists yet. */
function directPhoto(src: string | undefined): string {
  if (!src) return "";
  if (
    src.startsWith("/") ||
    src.startsWith("blob:") ||
    src.startsWith("data:") ||
    src.startsWith("http://") ||
    src.startsWith("https://")
  ) {
    return src;
  }
  return "";
}

/** A photo on the shared paper, cropped and scaled. No outline step. */
export function UniformPhoto({
  src,
  category,
  alt,
  className,
  eager = false,
}: {
  src: string;
  category: Category;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const { near, ref: nearRef } = useNearViewport(eager);
  const { width: cssWidth, height: cssHeight, ref: boxRef } = useElementBox();
  const bind = useCallback(
    (el: HTMLElement | null) => {
      nearRef(el);
      boxRef(el);
    },
    [nearRef, boxRef],
  );
  const shown = useUniformPhoto(src, category, {
    eager,
    near,
    cssWidth,
    cssHeight,
  });
  return (
    <div ref={bind} className={cn("relative", className)}>
      {shown ? (
        <img
          src={shown}
          alt={alt}
          className="h-full w-full object-contain"
          loading={eager ? "eager" : "lazy"}
          decoding="async"
        />
      ) : (
        <div className="absolute inset-0 paper-shimmer" aria-hidden />
      )}
    </div>
  );
}

/**
 * Tiles paint the full plate (:c) when it is already local or in the cloud
 * cache. :t is only the placeholder while :c loads. Drawer / Look kit / On you
 * pass thumb={false} and wait for :c. `separate` is the grid and the detail page.
 */
export function GarmentImg({
  garment,
  className,
  alt,
  thumb = true,
  eager = false,
  nudge = true,
  separate = false,
}: {
  garment: Garment;
  className?: string;
  alt?: string;
  thumb?: boolean;
  eager?: boolean;
  nudge?: boolean;
  separate?: boolean;
}) {
  const byteRev = useCoverByteRev();
  const clean = hasCleanCover(garment);
  const hasRender = useHasRender(garment.id);
  const chosen = coverChoiceOf(garment) === "render" && hasRender;
  const hold = !chosen && clean && !coverBytesKnown(garment);
  useEffect(() => {
    if (!hold) return;
    void noteGarmentCoverBytes(garment);
  }, [hold, garment, byteRev]);
  const show = chosen || (clean && !hold);
  const fullKey = !show ? "" : chosen ? imageKey(garment.id, "r") : (garment.cutoutSrc ?? "");
  const cloudSrc = show && !chosen && isCloudSrc(garment.cutoutSrc) ? garment.cutoutSrc : "";
  const thumbKey =
    !show || chosen
      ? ""
      : cloudSrc && !cloudSrc.endsWith("/o.jpg")
        ? cloudSrc
        : imageKey(garment.id, "t");
  const { near, ref: nearRef } = useNearViewport(eager);
  const { width: cssWidth, height: cssHeight, ref: boxRef } = useElementBox();
  const wantPlate = wantsFullPlate({ show, thumb, eager, near, separate, cssWidth });
  const plateKey = show && (chosen || wantPlate) ? fullKey : "";
  const thumbOnlyKey = show && thumbKey !== plateKey ? thumbKey : "";
  const plateSrc = useImageSrc(plateKey);
  const thumbSrc = useImageSrc(thumbOnlyKey);
  const direct = chosen
    ? ""
    : directPhoto(garment.cutoutSrc) || directPhoto(garment.imageSrc);
  const src = !show ? "" : plateSrc || thumbSrc || direct;
  const stableKey = uniformPlateKey(
    garment.id,
    derivedCategory(garment),
    (chosen ? fullKey : garment.cutoutSrc) || thumbKey || fullKey || "",
    coverHashOf(chosen ? fullKey : garment.cutoutSrc),
  );
  const uniform = useUniformPhoto(src, derivedCategory(garment), {
    eager,
    near,
    cacheKey: plateSrc ? stableKey : undefined,
    cssWidth,
    cssHeight,
    separate,
  });
  const node = useRef<HTMLElement | null>(null);
  const bind = useCallback(
    (el: HTMLElement | null) => {
      node.current = el;
      nearRef(el);
      boxRef(el);
    },
    [nearRef, boxRef],
  );
  const phoneOnly = isIdbKey(garment.cutoutSrc) || isIdbKey(garment.imageSrc);
  const showChip =
    show && nudge && phoneOnly && !isCloudSrc(garment.cutoutSrc) && !isCloudSrc(garment.imageSrc);

  useEffect(() => {
    if (!show) return;
    if (wantPlate && !chosen) requestCutout(garment.id, garment.cutoutSrc);
    if (!thumb || plateSrc) return;
    if (eager || thumbSrc) {
      if (!thumbSrc) requestThumb(garment.id);
      return;
    }
    const el = node.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) requestThumb(garment.id);
      },
      { rootMargin: "240px", threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [show, chosen, garment.id, garment.cutoutSrc, thumb, eager, thumbSrc, plateSrc, wantPlate]);

  return (
    <div
      ref={bind}
      data-garment-img=""
      className={cn("relative", className)}
    >
      {uniform ? (
        <img
          src={uniform}
          alt={alt ?? garment.name}
          className="h-full w-full object-contain"
          loading={eager ? "eager" : "lazy"}
          decoding="async"
        />
      ) : (
        <div className="absolute inset-0 paper-shimmer" aria-hidden />
      )}
      {showChip && (
        <span
          className="absolute bottom-1 left-1 z-10 max-w-[calc(100%-0.5rem)] truncate micro bg-paper/95 px-1.5 py-0.5 border border-hairline text-ink-soft"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            backupPhotos();
          }}
        >
          On this phone — Backup
        </span>
      )}
    </div>
  );
}
