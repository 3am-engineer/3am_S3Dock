import { useCallback, useState } from "react";
import { Download, X } from "lucide-react";
import type { Connection } from "./types";
import { call } from "./api";
import useDialogFocus from "./useDialogFocus";
export default function WorkspaceExport({
  connections,
  name,
  onClose,
  onSaved,
}: {
  connections: Connection[];
  name: string;
  onClose: () => void;
  onSaved: (path: string) => void;
}) {
  const [workspaceName, setName] = useState(name),
    [buckets, setBuckets] = useState<Record<string, string[]>>(() =>
      Object.fromEntries(connections.map((c) => [c.id, c.buckets])),
    ),
    [includeCredentials, setIncludeCredentials] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selected = connections
    .filter((c) => buckets[c.id]?.length)
    .map((c) => ({ ...c, buckets: buckets[c.id] }));
  const bucketCount = selected.reduce((n, c) => n + c.buckets.length, 0);
  const overLimit =
    selected.length > 20 ||
    bucketCount > 100 ||
    selected.some((c) => c.buckets.length > 50);
  function selectBuckets(id: string, names: string[]) {
    setBuckets((current) => ({ ...current, [id]: names }));
  }
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useDialogFocus(true, ".workspace-export", close);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const path = await call<string | null>("export_workspace", {
        name: workspaceName,
        connections: selected.map(({ id, name, provider, buckets }) => ({
          id,
          name,
          provider,
          buckets,
        })),
        includeCredentials,
      });
      if (path) {
        onSaved(path);
        onClose();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section
        className="small-modal workspace-export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
      >
        <div className="modal-title">
          <h2 id="export-title">Export workspace</h2>
          <button
            className="icon-button"
            aria-label="Close export"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <p>Save your connected storage providers and buckets as a .3am file.</p>
        <label className="export-name">
          Workspace name
          <input
            autoFocus
            disabled={busy}
            value={workspaceName}
            onChange={(e) => setName(e.target.value)}
            maxLength={160}
          />
        </label>
        <fieldset className="export-list" disabled={busy}>
          <legend>Connections to export</legend>
          {connections.map((c) => {
            const included = buckets[c.id] || [];
            return (
              <div key={c.id}>
                <label className="export-choice">
                  <input
                    type="checkbox"
                    checked={included.length > 0}
                    disabled={!c.buckets.length}
                    onChange={(e) =>
                      selectBuckets(c.id, e.target.checked ? c.buckets : [])
                    }
                  />
                  <span>
                    {c.name}
                    <small>
                      {c.provider}
                      {!c.buckets.length && " · No buckets available"}
                    </small>
                  </span>
                </label>
                {!!c.buckets.length && (
                  <details>
                    <summary>
                      {included.length} of {c.buckets.length} buckets selected
                    </summary>
                    {c.buckets.map((bucket) => (
                      <label key={bucket} className="export-choice">
                        <input
                          type="checkbox"
                          checked={included.includes(bucket)}
                          onChange={(e) =>
                            selectBuckets(
                              c.id,
                              e.target.checked
                                ? [...included, bucket]
                                : included.filter((name) => name !== bucket),
                            )
                          }
                        />
                        {bucket}
                      </label>
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </fieldset>
        <p>
          {selected.length}{" "}
          {selected.length === 1 ? "connection" : "connections"} · {bucketCount}{" "}
          {bucketCount === 1 ? "bucket" : "buckets"}
        </p>
        {overLimit && (
          <p role="alert" className="form-error">
            Select up to 20 connections and 100 buckets, with at most 50 buckets
            per connection.
          </p>
        )}
        <label className="check-label export-credentials">
          <input
            type="checkbox"
            disabled={busy}
            checked={includeCredentials}
            onChange={(e) => setIncludeCredentials(e.target.checked)}
          />
          Include connection credentials
        </label>
        <p>
          {includeCredentials
            ? "This file will contain access keys and any session tokens in plain text. Keep it private. Temporary credentials keep their existing expiry."
            : "Without credentials, this exports a configuration template. Add credentials to the file before importing it."}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          <button className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="button primary"
            disabled={
              busy || overLimit || !workspaceName.trim() || !selected.length
            }
            onClick={() => void save()}
          >
            <Download size={16} />
            {busy ? "Saving…" : "Save .3am file"}
          </button>
        </footer>
      </section>
    </div>
  );
}
