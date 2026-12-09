export type FileKind =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "archive"
  | "code"
  | "data"
  | "spreadsheet"
  | "presentation"
  | "document"
  | "font"
  | "executable"
  | "file";
const groups: Partial<Record<FileKind, string>> = {
  image:
    "jpg jpeg png gif webp svg avif heic heif bmp tif tiff ico raw psd ai eps",
  video: "mp4 m4v mov webm mkv avi mpg mpeg wmv flv ts m2ts 3gp",
  audio: "mp3 m4a wav ogg flac aac aiff opus wma",
  pdf: "pdf",
  archive: "zip gz gzip tar tgz bz2 xz 7z rar zst iso dmg",
  code: "js jsx ts tsx mjs cjs html htm css scss sass less py rs go java c cpp h hpp cs php rb swift kt sh bash zsh ps1 sql vue svelte dockerfile",
  data: "json jsonl ndjson yaml yml xml toml ini env conf config parquet avro sqlite db",
  spreadsheet: "csv tsv xls xlsx ods numbers",
  presentation: "ppt pptx odp key",
  document: "txt md mdx rst log doc docx odt rtf pages",
  font: "ttf otf woff woff2 eot",
  executable: "exe msi app apk deb rpm bin wasm",
};
export function fileKind(name: string, folder = false): FileKind {
  if (folder) return "folder";
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return (
    (Object.entries(groups).find(([, extensions]) =>
      extensions!.split(" ").includes(ext),
    )?.[0] as FileKind) || "file"
  );
}
export function fileLabel(name: string) {
  const kind = fileKind(name),
    ext = name.split(".").pop()?.toUpperCase();
  const label: Record<FileKind, string> = {
    folder: "Folder",
    image: "image",
    video: "video",
    audio: "audio",
    pdf: "document",
    archive: "archive",
    code: "source",
    data: "data",
    spreadsheet: "spreadsheet",
    presentation: "presentation",
    document: "document",
    font: "font",
    executable: "application",
    file: "File",
  };
  return kind === "file"
    ? name.includes(".")
      ? `${ext} file`
      : "File"
    : `${ext} ${label[kind]}`;
}
