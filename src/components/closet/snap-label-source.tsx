import { useRef } from "react";
import { PhotoSourceInputs } from "@/components/ui/photo-source";
import { CHOOSE_PHOTOS_LABEL, TAKE_PHOTO_LABEL } from "@/lib/camera";

/** Snap the label: camera or Photos. Does not open the official-listing picker. */
export function SnapLabelSource({
  disabled,
  onFile,
}: {
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="micro text-ink-soft"
        disabled={disabled}
        onClick={() => camRef.current?.click()}
      >
        Snap the label · {TAKE_PHOTO_LABEL}
      </button>
      <button
        type="button"
        className="micro text-ink-soft"
        disabled={disabled}
        onClick={() => libRef.current?.click()}
      >
        Snap the label · {CHOOSE_PHOTOS_LABEL}
      </button>
      <PhotoSourceInputs camRef={camRef} libRef={libRef} onFile={onFile} />
    </div>
  );
}
