import type { ObjectEntry } from "./types";
export function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const i = Math.min(
    Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
    4,
  );
  return `${(bytes / 1024 ** i).toLocaleString("en-US", { maximumFractionDigits: i ? 2 : 0 })} ${["B", "KB", "MB", "GB", "TB"][i]}`;
}
export { fileLabel as fileType } from "./fileKinds";
export function formatDate(value: string) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}
export function sortObjects(items: ObjectEntry[], sort: string, asc: boolean) {
  return [...items].sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    const n =
      sort === "size"
        ? a.size - b.size
        : sort === "modified"
          ? a.modified.localeCompare(b.modified)
          : a.name.localeCompare(b.name, undefined, { numeric: true });
    return asc ? n : -n;
  });
}
export function parentPrefix(prefix: string) {
  return prefix
    .split("/")
    .filter(Boolean)
    .slice(0, -1)
    .join("/")
    .replace(/(.+)/, "$1/");
}
