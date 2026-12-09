import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultFileColors,
  parseFileColors,
  resolveFileColor,
  normalizeExtension,
  iconInk,
} from "./fileColors";
describe("file icon colors", () => {
  it("starts with a distinct color for every category including folders", () => {
    expect(new Set(Object.values(defaultFileColors)).size).toBe(
      Object.keys(defaultFileColors).length,
    );
    expect(resolveFileColor("folder.pdf", true, parseFileColors(null))).toBe(
      defaultFileColors.folder,
    );
  });
  it("uses category colors with case-insensitive extension overrides", () => {
    const saved = parseFileColors(
      JSON.stringify({
        kinds: { video: "#123456", folder: "#abcdef" },
        extensions: { ".MP4": "#aabbcc" },
      }),
    );
    expect(resolveFileColor("movie.MP4", false, saved)).toBe("#aabbcc");
    expect(resolveFileColor("movie.mov", false, saved)).toBe("#123456");
    expect(resolveFileColor("movie.mp4", true, saved)).toBe("#abcdef");
  });
  it("ignores malformed saved values without losing valid colors", () => {
    expect(parseFileColors("not-json")).toEqual({ kinds: {}, extensions: {} });
    const saved = parseFileColors(
      JSON.stringify({
        kinds: { pdf: "url(bad)", video: "#123456", other: "#aabbcc" },
        extensions: { mp4: 12, "bad/path": "#aabbcc", ".PDF": "#123abc" },
      }),
    );
    expect(saved).toEqual({
      kinds: { video: "#123456" },
      extensions: { pdf: "#123abc" },
    });
  });
  it("validates extensions and chooses readable ink for custom extremes", () => {
    expect(normalizeExtension(" .DOCX ")).toBe("docx");
    for (const value of ["", ".", "a/b", "../../txt", "a b"]) {
      expect(normalizeExtension(value)).toBeNull();
    }
    expect(iconInk("#ffffff")).toBe("#17313d");
    expect(iconInk("#000000")).toBe("#ffffff");
  });
});
describe("saved color preferences", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });
  it("persists edits, loads them on restart, and resets category/extension choices", async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) || null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    let store = await import("./fileColors");
    store.setKindColor("folder", "#123456");
    store.setExtensionColor("PDF", "#abcdef");
    expect(store.parseFileColors(data.get(store.fileColorsKey)!)).toEqual({
      kinds: { folder: "#123456" },
      extensions: { pdf: "#abcdef" },
    });
    vi.resetModules();
    store = await import("./fileColors");
    store.setKindColor("video", "#654321");
    expect(
      store.parseFileColors(data.get(store.fileColorsKey)!).kinds.folder,
    ).toBe("#123456");
    store.resetKindColor("folder");
    store.removeExtensionColor("pdf");
    expect(store.parseFileColors(data.get(store.fileColorsKey)!)).toEqual({
      kinds: { video: "#654321" },
      extensions: {},
    });
    store.resetFileColors();
    expect(store.parseFileColors(data.get(store.fileColorsKey)!)).toEqual({
      kinds: {},
      extensions: {},
    });
    vi.unstubAllGlobals();
  });
  it("keeps working when preference storage is unavailable", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw Error("unavailable");
      },
      setItem: () => {
        throw Error("unavailable");
      },
    });
    const store = await import("./fileColors");
    expect(() => store.setKindColor("folder", "#123456")).not.toThrow();
    expect(() => store.resetFileColors()).not.toThrow();
    vi.unstubAllGlobals();
  });
});
