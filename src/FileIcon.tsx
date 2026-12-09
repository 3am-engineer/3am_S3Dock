import { fileKind } from "./fileKinds";
import { useFileColors, resolveFileColor, iconInk } from "./fileColors";
const labels = {
  folder: "",
  image: "IMG",
  video: "VID",
  audio: "♫",
  pdf: "PDF",
  archive: "ZIP",
  code: "</>",
  data: "{ }",
  spreadsheet: "XLS",
  presentation: "PPT",
  document: "DOC",
  font: "Aa",
  executable: "APP",
  file: "FILE",
};
export default function FileIcon({
  object,
  size = 20,
  colorOverride,
}: {
  object: { name: string; isFolder: boolean };
  size?: number;
  colorOverride?: string;
}) {
  const colors = useFileColors();
  const color =
    colorOverride || resolveFileColor(object.name, object.isFolder, colors);
  const ink = iconInk(color);
  const kind = fileKind(object.name, object.isFolder);
  const label = labels[kind];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 44"
      className={`file-kind file-kind-${kind} colorful-file-icon`}
      role="img"
      aria-label={kind}
      style={{ color }}
    >
      {kind === "folder" ? (
        <>
          <path
            d="M3 10a3 3 0 0 1 3-3h9l5 5h14a3 3 0 0 1 3 3v20H3Z"
            fill="currentColor"
          />
          <path d="M4 16h33v3H4z" fill={ink} opacity=".65" />
          <path d="M2 20h37l-3 17H5z" fill="currentColor" />
        </>
      ) : (
        <>
          <path
            d="M8 2h17l10 10v27a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z"
            fill="currentColor"
          />
          <path d="M25 2v8a2 2 0 0 0 2 2h8Z" fill="#102630" opacity=".28" />
          {size >= 30 ? (
            <text
              x="20"
              y="29"
              textAnchor="middle"
              fill={ink}
              fontSize={label.length > 3 ? 8 : 10}
              fontWeight="750"
              fontFamily="-apple-system, sans-serif"
            >
              {label}
            </text>
          ) : kind === "video" ? (
            <path d="m16 19 10 6-10 6z" fill={ink} />
          ) : kind === "image" ? (
            <>
              <circle cx="15" cy="20" r="3" fill={ink} />
              <path d="m10 33 8-8 5 4 4-5 4 9z" fill={ink} />
            </>
          ) : (
            <path
              d="M12 22h15M12 27h15M12 32h10"
              stroke={ink}
              strokeWidth="2"
              opacity=".9"
            />
          )}
        </>
      )}
    </svg>
  );
}
