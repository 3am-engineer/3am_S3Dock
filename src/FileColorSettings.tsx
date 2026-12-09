import { useState } from "react";
import { RotateCcw, X } from "lucide-react";
import FileIcon from "./FileIcon";
import {
  defaultFileColors,
  fileColorTypes,
  useFileColors,
  setKindColor,
  resetKindColor,
  resetFileColors,
  normalizeExtension,
  resolveFileColor,
  setExtensionColor,
  removeExtensionColor,
} from "./fileColors";
export default function FileColorSettings() {
  const colors = useFileColors();
  const [extension, setExtension] = useState("");
  const [error, setError] = useState("");
  return (
    <section
      className="file-color-settings"
      aria-labelledby="file-colors-title"
    >
      <header>
        <div>
          <h3 id="file-colors-title">File colors</h3>
          <p>
            Choose icon colors for both panes. Changes apply immediately in
            light and dark mode.
          </p>
        </div>
        <button
          className="button"
          onClick={resetFileColors}
          disabled={
            !Object.keys(colors.kinds).length &&
            !Object.keys(colors.extensions).length
          }
        >
          <RotateCcw size={14} />
          Reset all
        </button>
      </header>
      <div className="file-color-grid">
        {fileColorTypes.map(({ kind, label, example, extensions }) => {
          const color = colors.kinds[kind] || defaultFileColors[kind];
          return (
            <div className="file-color-row" key={kind}>
              <FileIcon
                object={{ name: example, isFolder: kind === "folder" }}
                size={34}
                colorOverride={color}
              />
              <label htmlFor={`color-${kind}`}>
                <strong>{label}</strong>
                <small>{extensions}</small>
              </label>
              <input
                id={`color-${kind}`}
                type="color"
                value={color}
                onChange={(e) => setKindColor(kind, e.target.value)}
                title={`${label}: ${color}`}
              />
              <button
                className="icon-button small"
                aria-label={`Reset ${label.toLowerCase()} color`}
                disabled={!colors.kinds[kind]}
                onClick={() => resetKindColor(kind)}
              >
                <RotateCcw size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <details className="extension-colors">
        <summary>Colors for specific extensions</summary>
        <p>Override a group color for one extension, such as .mp4 or .docx.</p>
        {Object.entries(colors.extensions)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([ext, color]) => (
            <div className="file-color-row" key={ext}>
              <FileIcon
                object={{ name: `example.${ext}`, isFolder: false }}
                size={30}
              />
              <label htmlFor={`ext-color-${ext}`}>
                <strong>.{ext}</strong>
              </label>
              <input
                type="color"
                id={`ext-color-${ext}`}
                value={color}
                onChange={(e) => setExtensionColor(ext, e.target.value)}
              />
              <button
                className="icon-button small"
                aria-label={`Remove .${ext} color override`}
                onClick={() => removeExtensionColor(ext)}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const ext = normalizeExtension(extension);
            if (!ext) {
              setError("Enter a file extension, such as mp4 or docx.");
              return;
            }
            if (
              Object.keys(colors.extensions).length >= 200 &&
              !Object.hasOwn(colors.extensions, ext)
            ) {
              setError("You can customize up to 200 extensions.");
              return;
            }
            setExtensionColor(
              ext,
              resolveFileColor(`file.${ext}`, false, colors),
            );
            setExtension("");
            setError("");
          }}
        >
          <input
            aria-label="File extension"
            value={extension}
            onChange={(e) => setExtension(e.target.value)}
            placeholder="e.g. .mp4"
            maxLength={21}
          />
          <button className="button" type="submit">
            Add extension
          </button>
        </form>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </details>
    </section>
  );
}
