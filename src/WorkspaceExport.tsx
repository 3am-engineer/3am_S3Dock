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
    [includeCredentials, setIncludeCredentials] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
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
        connections: connections.map(({ id, name, provider, buckets }) => ({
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
            value={workspaceName}
            onChange={(e) => setName(e.target.value)}
            maxLength={160}
          />
        </label>
        <p>
          {connections.length}{" "}
          {connections.length === 1 ? "connection" : "connections"} ·{" "}
          {connections.reduce((n, c) => n + c.buckets.length, 0)} buckets
        </p>
        <label className="check-label export-credentials">
          <input
            type="checkbox"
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
            disabled={busy || !workspaceName.trim() || !connections.length}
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
