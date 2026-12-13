/**
 * Dev/test render counter. Production leaves the sink unset, so a keystroke
 * pays one null check. Tests set the sink and read which component rendered.
 */
type SheetRenderSink = (id: string) => void;

let sink: SheetRenderSink | null = null;

export function setSheetRenderSink(next: SheetRenderSink | null) {
  sink = next;
}

export function noteSheetRender(id: string) {
  sink?.(id);
}
