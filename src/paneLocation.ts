import type { Destination } from "./ExplorerTransfers";
export type LocalRoot = { id: string; name: string; path: string };
export type PaneLocation =
  | { kind: "empty" }
  | { kind: "local"; root: LocalRoot | null; relative: string }
  | { kind: "remote"; connectionId: string; bucket: string; prefix: string };
export const locationKey = (l: PaneLocation) =>
  l.kind === "remote"
    ? JSON.stringify([l.connectionId, l.bucket])
    : l.kind === "local"
      ? `local:${l.root?.id || ""}`
      : "empty";
export const locationPath = (l: PaneLocation) =>
  l.kind === "remote" ? l.prefix : l.kind === "local" ? l.relative : "";
export function destination(l: PaneLocation): Destination | null {
  if (l.kind === "remote") return l;
  if (l.kind === "local" && l.root)
    return { kind: "local", rootId: l.root.id, relative: l.relative };
  return null;
}
export function locationLabel(l: PaneLocation) {
  return l.kind === "remote"
    ? `s3://${l.bucket}/${l.prefix}`
    : l.kind === "local" && l.root
      ? `${l.root.path}${l.relative ? "/" + l.relative : ""}`
      : "Choose a location";
}
export function atPath(l: PaneLocation, path: string): PaneLocation {
  return l.kind === "remote"
    ? { ...l, prefix: path }
    : l.kind === "local"
      ? { ...l, relative: path }
      : l;
}
