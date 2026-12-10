import { useEffect, useRef } from "react";
import { requestCutout, requestThumb } from "@/lib/cloud/blobs";
import { isCloudSrc } from "@/lib/cloud/src";
import { backupPhotos } from "@/lib/cloud/sync";
import { derivedCategory } from "@/lib/garment-category";
import { imageKey, isIdbKey } from "@/lib/images";
import { coverBytesKnown, coverHashOf, hasCleanCover } from "@/lib/plate";
import { noteGarmentCoverBytes } from "@/lib/plate-pass";
import { useCoverByteRev } from "@/lib/use-clean-cover";
import { useImageSrc } from "@/lib/use-image";
import { uniformPlateKey, useNearViewport, useUniformPhoto } from "@/lib/use-uniform-photo";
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
  const near = useNearViewport(eager);
  const shown = useUniformPhoto(src, category, { eager, near: near.near });
  return (
    <div ref={near.ref} className={cn("relative", className)}>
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

/** Grid uses :t only. Drawer / Look kit / On you pass thumb={false} for :c. */
export function GarmentImg({
  garment,
  className,
  alt,
  thumb = true,
  eager = false,
  nudge = true,
}: {
  garment: Garment;
  className?: string;
  alt?: string;
  thumb?: boolean;
  eager?: boolean;
  nudge?: boolean;
}) {
  const byteRev = useCoverByteRev();
  const clean = hasCleanCover(garment);
  const hold = clean && !coverBytesKnown(garment);
  useEffect(() => {
    if (!hold) return;
    void noteGarmentCoverBytes(garment);
  }, [hold, garment, byteRev]);
  const show = clean && !hold;
  const fullKey = show ? garment.cutoutSrc : "";
  const cloudSrc = show && isCloudSrc(garment.cutoutSrc) ? garment.cutoutSrc : "";
  const thumbKey = !show
    ? ""
    : cloudSrc && !cloudSrc.endsWith("/o.jpg")
      ? cloudSrc
      : imageKey(garment.id, "t");
  const thumbSrc = useImageSrc(thumbKey);
  const fullSrc = useImageSrc(thumb ? "" : fullKey);
  const direct =
    directPhoto(garment.cutoutSrc) || directPhoto(garment.imageSrc);
  const src = !show ? "" : thumb ? thumbSrc || direct : fullSrc || thumbSrc || direct;
  const stableKey = uniformPlateKey(
    garment.id,
    derivedCategory(garment),
    garment.cutoutSrc || thumbKey || fullKey || "",
    coverHashOf(garment.cutoutSrc),
  );
  const near = useNearViewport(eager);
  const uniform = useUniformPhoto(src, derivedCategory(garment), { eager, near: near.near, cacheKey: stableKey });
  const node = useRef<HTMLElement | null>(null);
  const phoneOnly = isIdbKey(garment.cutoutSrc) || isIdbKey(garment.imageSrc);
  const showChip =
    show && nudge && phoneOnly && !isCloudSrc(garment.cutoutSrc) && !isCloudSrc(garment.imageSrc);

  useEffect(() => {
    if (!show) return;
    if (!thumb) {
      requestCutout(garment.id, garment.cutoutSrc);
      return;
    }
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
  }, [show, garment.id, garment.cutoutSrc, thumb, eager, thumbSrc]);

  return (
    <div
      ref={(el) => {
        node.current = el;
        near.ref(el);
      }}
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
