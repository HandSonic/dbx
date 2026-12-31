import { describe, expect, it } from "vitest";
import { parseTabDragPayload, serializeTabDragPayload, tabEdgeDrop, TAB_DRAG_MIME } from "@/lib/tabs/tabDrag";

describe("tab drag payload", () => {
  it("serializes and parses a valid payload", () => {
    const raw = serializeTabDragPayload({ tabId: "tab-1", sourceGroupId: "group-1" });
    expect(raw).toContain(TAB_DRAG_MIME);
    expect(parseTabDragPayload(raw)).toEqual({ mime: TAB_DRAG_MIME, tabId: "tab-1", sourceGroupId: "group-1" });
  });

  it("rejects malformed payloads", () => {
    expect(parseTabDragPayload("not-json")).toBeNull();
    expect(parseTabDragPayload(JSON.stringify({ tabId: "tab-1" }))).toBeNull();
  });

  it("rejects payloads carrying a foreign MIME discriminator", () => {
    expect(parseTabDragPayload(JSON.stringify({ mime: "application/json", tabId: "tab-1", sourceGroupId: "group-1" }))).toBeNull();
  });

  it("exposes the custom MIME type", () => {
    expect(TAB_DRAG_MIME).toBe("application/x-dbx-tab");
  });
});

describe("reordering when the dragged tab's edge crosses a neighbour", () => {
  const box = (left: number, right: number, top = 0, bottom = 28) => ({ left, right, top, bottom });
  const args = {
    vertical: false,
    source: box(100, 300),
    clip: box(0, 450),
    neighbors: [
      { id: "left", bounds: box(0, 100) },
      { id: "narrow", bounds: box(300, 360) },
      { id: "wrapped", bounds: box(340, 386, 28, 56) },
      { id: "next", bounds: box(360, 440) },
      { id: "hidden", bounds: box(440, 560) },
    ],
  };
  it("uses travel from the grab point, even with the pointer still over the wide source", () => {
    expect(tabEdgeDrop({ ...args, delta: 29 })).toBeNull();
    expect(tabEdgeDrop({ ...args, delta: 30 })).toEqual({ tabId: "narrow", position: "after" });
    expect(tabEdgeDrop({ ...args, delta: -49 })).toBeNull();
    expect(tabEdgeDrop({ ...args, delta: -50 })).toEqual({ tabId: "left", position: "before" });
  });
  it("ignores other rows, offscreen tabs and iteration order", () => {
    expect(tabEdgeDrop({ ...args, delta: 85 })?.tabId).toBe("narrow");
    expect(tabEdgeDrop({ ...args, delta: 250, neighbors: [...args.neighbors].reverse() })?.tabId).toBe("next");
  });
  it("works down and up in vertical tabs", () => {
    const vertical = {
      vertical: true,
      source: box(0, 120, 60, 100),
      clip: box(0, 120, 0, 200),
      neighbors: [
        { id: "top", bounds: box(0, 120, 0, 60) },
        { id: "bottom", bounds: box(0, 120, 100, 160) },
      ],
    };
    expect(tabEdgeDrop({ ...vertical, delta: 30 })).toEqual({ tabId: "bottom", position: "after" });
    expect(tabEdgeDrop({ ...vertical, delta: -30 })).toEqual({ tabId: "top", position: "before" });
  });
});
