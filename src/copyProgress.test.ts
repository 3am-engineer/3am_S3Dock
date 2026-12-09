import { describe, it, expect } from "vitest";
import { copyProgress } from "./copyProgress";
import type { Transfer } from "./types";
const transfer = (
  id: string,
  bytes: number,
  total: number,
  status: Transfer["status"] = "active",
): Transfer => ({
  id,
  name: id,
  key: id,
  direction: "upload",
  bytes,
  total,
  status,
});
describe("copy progress", () => {
  it("distinguishes existing destination skips from failures", () => {
    const progress = copyProgress(
      { existing: transfer("existing", 0, 100, "skipped") },
      100,
    );
    expect(progress.skipped).toBe(1);
    expect(progress.failed).toBe(0);
    expect(progress.completed).toBe(0);
    expect(progress.current).toBeUndefined();
  });
  it("adds bytes across files without double counting updates", () => {
    const rows = { a: transfer("a", 50, 100), b: transfer("b", 20, 100) };
    rows.a = transfer("a", 100, 100, "completed");
    expect(copyProgress(rows, 200)).toEqual({
      bytes: 120,
      completed: 1,
      skipped: 0,
      failed: 0,
      percent: 60,
      current: "b",
    });
  });
  it("does not claim completion before the command resolves", () => {
    expect(
      copyProgress({ a: transfer("a", 100, 100, "completed") }, 100).percent,
    ).toBe(99);
  });
  it("handles empty folders and partial failure without NaN", () => {
    expect(copyProgress({}, 0).percent).toBe(0);
    const p = copyProgress({ a: transfer("a", 25, 100, "failed") }, 100);
    expect(p.failed).toBe(1);
    expect(p.bytes).toBe(25);
    expect(p.completed).toBe(0);
  });
});
