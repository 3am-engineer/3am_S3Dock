import { describe, expect, it } from "vitest";
import { fileKind, fileLabel } from "./fileKinds";
describe("File types shared by both browsers", () => {
  it.each([
    ["clip.MP4", "video"],
    ["clip.mov", "video"],
    ["recording.flac", "audio"],
    ["manual.PDF", "pdf"],
    ["photo.HEIC", "image"],
    ["drawing.svg", "image"],
    ["backup.tar.gz", "archive"],
    ["index.tsx", "code"],
    ["Dockerfile", "code"],
    [".env", "data"],
    ["events.parquet", "data"],
    ["budget.xlsx", "spreadsheet"],
    ["slides.key", "presentation"],
    ["notes.md", "document"],
    ["font.woff2", "font"],
    ["installer.dmg", "archive"],
    ["app.wasm", "executable"],
    ["LICENSE", "file"],
    ["unknown.xyz", "file"],
  ])("classifies %s", (name, kind) => expect(fileKind(name)).toBe(kind));
  it("treats dotted folders as folders and preserves useful unknown extensions", () => {
    expect(fileKind("archive.mp4", true)).toBe("folder");
    expect(fileLabel("design.unknown")).toBe("UNKNOWN file");
  });
});
