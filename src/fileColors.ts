import { useSyncExternalStore } from "react";
import { fileKind, type FileKind } from "./fileKinds";
export const defaultFileColors: Record<FileKind, string> = {
  folder: "#f7b955",
  image: "#a06be0",
  video: "#637ae5",
  audio: "#d764ad",
  pdf: "#e55b52",
  archive: "#bb8c4d",
  code: "#547bbc",
  data: "#348e92",
  spreadsheet: "#20b877",
  presentation: "#ef9249",
  document: "#26a6c5",
  font: "#9678c4",
  executable: "#596c86",
  file: "#8597a6",
};
export const fileColorTypes: {
  kind: FileKind;
  label: string;
  example: string;
  extensions: string;
}[] = [
  {
    kind: "folder",
    label: "Folders",
    example: "Folder",
    extensions: "All folders",
  },
  {
    kind: "pdf",
    label: "PDF documents",
    example: "example.pdf",
    extensions: "PDF",
  },
  {
    kind: "document",
    label: "Documents",
    example: "example.docx",
    extensions: "DOC, DOCX, TXT, MD…",
  },
  {
    kind: "spreadsheet",
    label: "Spreadsheets",
    example: "example.xlsx",
    extensions: "XLS, XLSX, CSV…",
  },
  {
    kind: "presentation",
    label: "Presentations",
    example: "example.pptx",
    extensions: "PPT, PPTX, KEY…",
  },
  {
    kind: "image",
    label: "Images",
    example: "example.jpg",
    extensions: "JPG, PNG, SVG, WEBP…",
  },
  {
    kind: "video",
    label: "Videos",
    example: "example.mp4",
    extensions: "MP4, MOV, WEBM…",
  },
  {
    kind: "audio",
    label: "Audio",
    example: "example.mp3",
    extensions: "MP3, WAV, FLAC…",
  },
  {
    kind: "archive",
    label: "Archives",
    example: "example.zip",
    extensions: "ZIP, RAR, TAR…",
  },
  {
    kind: "code",
    label: "Source code",
    example: "example.ts",
    extensions: "JS, TS, PY, RS…",
  },
  {
    kind: "data",
    label: "Data & configuration",
    example: "example.json",
    extensions: "JSON, YAML, XML…",
  },
  {
    kind: "font",
    label: "Fonts",
    example: "example.ttf",
    extensions: "TTF, OTF, WOFF…",
  },
  {
    kind: "executable",
    label: "Applications",
    example: "example.exe",
    extensions: "EXE, APP, APK…",
  },
  {
    kind: "file",
    label: "Other files",
    example: "example.unknown",
    extensions: "Unrecognized types",
  },
];
export type FileColors = {
  kinds: Partial<Record<FileKind, string>>;
  extensions: Record<string, string>;
};
export const fileColorsKey = "3am-dock-file-colors-v1";
const hex = /^#[0-9a-f]{6}$/i;
export function normalizeExtension(value: string): string | null {
  const ext = value.trim().replace(/^\./, "").toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,19}$/.test(ext) ? ext : null;
}
export function parseFileColors(raw: string | null): FileColors {
  const result: FileColors = { kinds: {}, extensions: {} };
  try {
    const value = JSON.parse(raw || "null");
    if (!value || typeof value !== "object") return result;
    for (const kind of Object.keys(defaultFileColors) as FileKind[]) {
      const color = value.kinds?.[kind];
      if (typeof color === "string" && hex.test(color))
        result.kinds[kind] = color.toLowerCase();
    }
    if (value.extensions && typeof value.extensions === "object")
      for (const [ext, color] of Object.entries(value.extensions).slice(
        0,
        200,
      )) {
        const normalized = normalizeExtension(ext);
        if (normalized && typeof color === "string" && hex.test(color))
          result.extensions[normalized] = color.toLowerCase();
      }
  } catch {
    /* Invalid saved settings fall back to defaults. */
  }
  return result;
}
export function resolveFileColor(
  name: string,
  isFolder: boolean,
  colors: FileColors,
): string {
  const kind = fileKind(name, isFolder);
  const ext = name.includes(".")
    ? name.split(".").pop()!.toLowerCase()
    : name.toLowerCase();
  return (
    (!isFolder && Object.hasOwn(colors.extensions, ext)
      ? colors.extensions[ext]
      : undefined) ||
    colors.kinds[kind] ||
    defaultFileColors[kind]
  );
}
export function iconInk(color: string): string {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.4
    ? "#17313d"
    : "#ffffff";
}
let saved: FileColors = { kinds: {}, extensions: {} };
try {
  saved = parseFileColors(localStorage.getItem(fileColorsKey));
} catch {
  /* Session-only when unavailable. */
}
const listeners = new Set<() => void>();
function publish(value: FileColors) {
  saved = value;
  try {
    localStorage.setItem(fileColorsKey, JSON.stringify(value));
  } catch {
    /* Keep session colors. */
  }
  listeners.forEach((notify) => notify());
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === fileColorsKey || e.key === null) {
      saved = parseFileColors(e.newValue);
      listeners.forEach((notify) => notify());
    }
  });
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export const useFileColors = () =>
  useSyncExternalStore(
    subscribe,
    () => saved,
    () => saved,
  );
export function setKindColor(kind: FileKind, color: string) {
  if (hex.test(color))
    publish({
      ...saved,
      kinds: { ...saved.kinds, [kind]: color.toLowerCase() },
    });
}
export function resetKindColor(kind: FileKind) {
  const kinds = { ...saved.kinds };
  delete kinds[kind];
  publish({ ...saved, kinds });
}
export function setExtensionColor(ext: string, color: string) {
  const normalized = normalizeExtension(ext);
  if (normalized && hex.test(color))
    publish({
      ...saved,
      extensions: { ...saved.extensions, [normalized]: color.toLowerCase() },
    });
}
export function removeExtensionColor(ext: string) {
  const extensions = { ...saved.extensions };
  delete extensions[ext];
  publish({ ...saved, extensions });
}
export function resetFileColors() {
  publish({ kinds: {}, extensions: {} });
}
