import { useEffect, useState } from "react";
import { ADD_THIS_PIECE, NOT_NOW } from "@/lib/buy-check/copy";
import { boughtPending, clearBoughtPhoto, loadBoughtPhoto } from "@/lib/buy-check/handoff";

export function BoughtPhoto({ onAdd }: { onAdd: (file: File) => void | Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState("");

  useEffect(() => {
    let live = true;
    let url = "";
    void (async () => {
      if (!boughtPending()) return;
      const next = await loadBoughtPhoto();
      if (!live || !next) return;
      url = URL.createObjectURL(next);
      setFile(next);
      setSrc(url);
    })();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  if (!file || !src) return null;

  return (
    <div className="border border-hairline bg-card p-4" data-bought-photo>
      <img src={src} alt="" className="mx-auto max-h-64 object-contain" />
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
          onClick={() => {
            const photo = file;
            void (async () => {
              await clearBoughtPhoto();
              setFile(null);
              setSrc("");
              await onAdd(photo);
            })();
          }}
        >
          {ADD_THIS_PIECE}
        </button>
        <button
          type="button"
          className="inline-flex h-11 items-center border border-hairline px-4 text-sm text-ink-soft hover:border-hairline-strong"
          onClick={() => {
            void clearBoughtPhoto();
            setFile(null);
            setSrc("");
          }}
        >
          {NOT_NOW}
        </button>
      </div>
    </div>
  );
}
