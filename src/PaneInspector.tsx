import { useEffect, useState, useCallback } from "react";
import { X, Copy, Pencil, Download, Link2, LoaderCircle } from "lucide-react";
import type { ObjectEntry, ObjectDetails, Version } from "./types";
import type { PaneLocation } from "./paneLocation";
import { locationLabel } from "./paneLocation";
import { call, copyText } from "./api";
import { formatBytes, formatDate, fileType } from "./utils";
import FilePreview from "./FilePreview";
import FileIcon from "./FileIcon";
import useDialogFocus from "./useDialogFocus";
export default function PaneInspector({
  entry,
  location,
  paneId,
  initialTab,
  onRename,
  onClose,
}: {
  entry: ObjectEntry;
  location: PaneLocation;
  paneId: string;
  initialTab: string;
  onRename?: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab),
    [details, setDetails] = useState<ObjectDetails | null>(null),
    [versions, setVersions] = useState<Version[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [expires, setExpires] = useState(3600),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useDialogFocus(true, `#${paneId}-inspector`, close);
  const remote = location.kind === "remote";
  useEffect(() => {
    let alive = true;
    setError("");
    if (!remote || tab === "preview") return;
    setLoading(true);
    const args = {
      connectionId: location.connectionId,
      bucket: location.bucket,
      key: entry.key,
    };
    const promise =
      tab === "versions"
        ? call<Version[]>("object_versions", args).then((v) => {
            if (alive) setVersions(v);
          })
        : call<ObjectDetails>("object_details", args).then((v) => {
            if (alive) setDetails(v);
          });
    promise
      .catch((e) => {
        if (alive) setError(String(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, entry.key, location, remote]);
  async function share() {
    if (location.kind !== "remote") return;
    setBusy(true);
    setError("");
    try {
      const value = await call<string>("presign_object", {
        connectionId: location.connectionId,
        bucket: location.bucket,
        key: entry.key,
        expires,
      });
      setUrl(value);
      await copyText(value);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="preview-backdrop">
      <section
        className="preview-dialog pane-inspector"
        id={`${paneId}-inspector`}
        role="dialog"
        aria-modal="true"
        aria-label={`Preview ${entry.name}`}
      >
        <header>
          <FileIcon object={entry} />
          <strong>{entry.name}</strong>
          <button
            className="icon-button"
            disabled={busy || !onRename}
            onClick={onRename}
            aria-label="Rename file"
            title="Rename file"
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon-button"
            autoFocus
            aria-label="Close file inspector"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div
          className="pane-inspector-tabs"
          role="tablist"
          aria-label="File information"
        >
          {["preview", "details", "versions"].map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              disabled={t === "versions" && !remote}
              onClick={() => setTab(t)}
            >
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
        <div className="pane-inspector-content">
          {tab === "preview" &&
            (location.kind === "remote" ? (
              <FilePreview
                name={entry.name}
                source={{
                  connectionId: location.connectionId,
                  bucket: location.bucket,
                  key: entry.key,
                }}
              />
            ) : location.kind === "local" && location.root ? (
              <FilePreview
                name={entry.name}
                source={{ rootId: location.root.id, relative: entry.key }}
              />
            ) : null)}
          {loading && (
            <p role="status">
              <LoaderCircle className="spin" size={16} /> Loading…
            </p>
          )}
          {tab === "details" && (
            <>
              <p className="pane-file-path">
                {locationLabel(location)}
                {remote ? entry.name : `/${entry.name}`}
              </p>
              <dl className="pane-metadata">
                <dt>Size</dt>
                <dd>{formatBytes(details?.size ?? entry.size)}</dd>
                <dt>Type</dt>
                <dd>{details?.contentType || fileType(entry.name)}</dd>
                {remote && (
                  <>
                    <dt>Modified</dt>
                    <dd>{formatDate(details?.modified || entry.modified)}</dd>
                    <dt>Storage class</dt>
                    <dd>{details?.storageClass || entry.storageClass}</dd>
                    <dt>ETag</dt>
                    <dd>{details?.etag || entry.etag}</dd>
                  </>
                )}
                {Object.entries(details?.metadata || {}).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {tab === "versions" &&
            !loading &&
            (versions.length ? (
              versions.map((v) => (
                <div className="version-row" key={v.id}>
                  <div>
                    <strong>
                      {v.deleted
                        ? "Delete marker"
                        : v.latest
                          ? "Current version"
                          : "Previous version"}
                    </strong>
                    <p>
                      {formatDate(v.modified)} · {formatBytes(v.size)}
                    </p>
                    <code>{v.id}</code>
                  </div>
                </div>
              ))
            ) : (
              <p>No versions returned by this provider.</p>
            ))}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <span>
            {fileType(entry.name)} · {formatBytes(entry.size)}
          </span>
          {remote && (
            <div className="pane-share">
              <select
                aria-label="Presigned link expiration"
                value={expires}
                onChange={(e) => setExpires(Number(e.target.value))}
              >
                <option value={900}>15 minutes</option>
                <option value={3600}>1 hour</option>
                <option value={86400}>24 hours</option>
                <option value={604800}>7 days</option>
              </select>
              <button
                className="button"
                disabled={busy}
                onClick={() => void share()}
              >
                <Link2 size={14} />
                Copy link
              </button>
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  if (location.kind === "remote") {
                    setBusy(true);
                    void call("download_object", {
                      connectionId: location.connectionId,
                      bucket: location.bucket,
                      key: entry.key,
                    })
                      .catch((e) => setError(String(e)))
                      .finally(() => setBusy(false));
                  }
                }}
              >
                <Download size={14} />
                Download
              </button>
            </div>
          )}
          {url && (
            <label className="pane-link">
              <Copy size={14} />
              <input
                aria-label="Generated presigned URL"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
            </label>
          )}
        </footer>
      </section>
    </div>
  );
}
