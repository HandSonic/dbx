export const TAB_DRAG_MIME = "application/x-dbx-tab";

export interface TabDragPayload {
  mime: typeof TAB_DRAG_MIME;
  tabId: string;
  sourceGroupId: string;
}

/**
 * Serializes the drag contract under the project's custom MIME type. The MIME
 * value travels inside the payload as a discriminator, so a drop handler can
 * reject foreign or stale payloads before touching store state.
 */
export function serializeTabDragPayload(payload: { tabId: string; sourceGroupId: string }): string {
  return JSON.stringify({ mime: TAB_DRAG_MIME, tabId: payload.tabId, sourceGroupId: payload.sourceGroupId });
}

export function parseTabDragPayload(raw: string): TabDragPayload | null {
  try {
    const value = JSON.parse(raw) as Partial<TabDragPayload>;
    if (value.mime === TAB_DRAG_MIME && typeof value.tabId === "string" && typeof value.sourceGroupId === "string") {
      return { mime: TAB_DRAG_MIME, tabId: value.tabId, sourceGroupId: value.sourceGroupId };
    }
    return null;
  } catch {
    return null;
  }
}

type TabBounds = Pick<DOMRectReadOnly, "top" | "bottom" | "left" | "right">;

/** Reorder within a single strip using the leading edge, not the grab point.
 * A wide tab can pass several complete neighbours while the pointer is still
 * over the source. Only midpoints visible in the original row participate. */
export function tabEdgeDrop(options: { vertical: boolean; source: TabBounds; clip: TabBounds; delta: number; neighbors: Iterable<{ id: string; bounds: TabBounds }> }) {
  const { vertical, source, clip, delta, neighbors } = options;
  if (!delta) return null;
  const start = vertical ? "top" : "left";
  const end = vertical ? "bottom" : "right";
  const crossStart = vertical ? "left" : "top";
  const crossEnd = vertical ? "right" : "bottom";
  const forward = delta > 0;
  const origin = source[forward ? end : start];
  const edge = origin + delta;
  let target: string | null = null;
  let last = origin;
  for (const { id, bounds } of neighbors) {
    if (bounds[start] >= bounds[end] || bounds[crossStart] >= bounds[crossEnd] || bounds[crossEnd] <= source[crossStart] || bounds[crossStart] >= source[crossEnd]) continue;
    const middle = (bounds[start] + bounds[end]) / 2;
    if (middle < clip[start] || middle > clip[end]) continue;
    if (forward ? middle > last && middle <= edge : middle < last && middle >= edge) {
      target = id;
      last = middle;
    }
  }
  return target ? { tabId: target, position: forward ? ("after" as const) : ("before" as const) } : null;
}
