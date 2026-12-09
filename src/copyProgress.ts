import type { Transfer } from "./types";
/** A transfer ID is updated in place; retries/new files have distinct IDs. */
export function copyProgress(
  transfers: Record<string, Transfer>,
  totalBytes: number,
) {
  const items = Object.values(transfers);
  const bytes = items.reduce((sum, t) => sum + Math.min(t.bytes, t.total), 0);
  return {
    bytes,
    completed: items.filter((t) => t.status === "completed").length,
    skipped: items.filter((t) => t.status === "skipped").length,
    failed: items.filter((t) => t.status === "failed").length,
    percent:
      totalBytes > 0 ? Math.min(99, Math.floor((bytes / totalBytes) * 100)) : 0,
    current: [...items].reverse().find((t) => t.status === "active")?.name,
  };
}
