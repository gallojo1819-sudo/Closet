import { useEffect, useState } from "react";
import { getImage, imageKey, watchImage } from "./images";

/**
 * True only when this device has the clean-up render in IndexedDB.
 * coverChoice can sync without the file. A miss leaves the cut-out in place.
 * Does not write the garment and does not upload the render.
 */
export function useHasRender(id: string): boolean {
  const key = imageKey(id, "r");
  const [has, setHas] = useState(false);
  useEffect(() => {
    let live = true;
    setHas(false);
    const read = () => {
      void getImage(key)
        .then((blob) => {
          if (live) setHas(Boolean(blob && blob.size > 0));
        })
        .catch(() => {
          if (live) setHas(false);
        });
    };
    read();
    const stop = watchImage(key, read);
    return () => {
      live = false;
      stop();
    };
  }, [key]);
  return has;
}
