import { describe, it, expect } from "vitest";
import { formatBytes, parentPrefix, sortObjects } from "./utils";
import type { ObjectEntry } from "./types";
describe("Object navigation and sorting", () => {
  it("preserves Unicode and space-containing prefixes", () => {
    expect(parentPrefix("images/東京 launch/")).toBe("images/");
    expect(parentPrefix("images/")).toBe("");
    expect(parentPrefix("")).toBe("");
  });
  it("keeps folders first in both sort directions", () => {
    const objects: ObjectEntry[] = [
      {
        key: "large",
        name: "large",
        size: 100,
        modified: "",
        storageClass: "",
        isFolder: false,
        etag: "",
      },
      {
        key: "folder/",
        name: "folder",
        size: 0,
        modified: "",
        storageClass: "",
        isFolder: true,
        etag: "",
      },
      {
        key: "small",
        name: "small",
        size: 2,
        modified: "",
        storageClass: "",
        isFolder: false,
        etag: "",
      },
    ];
    for (const asc of [true, false]) {
      const sorted = sortObjects(objects, "size", asc);
      expect(sorted[0].isFolder).toBe(true);
      expect(sorted.slice(1).map((o) => o.size)).toEqual(
        asc ? [2, 100] : [100, 2],
      );
    }
  });
  it("formats sizes including empty objects", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
  });
});
