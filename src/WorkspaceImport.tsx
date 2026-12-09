import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileUp,
  Link2,
  X,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  ArrowLeft,
  Download,
  LockKeyhole,
} from "lucide-react";
import { call, native } from "./api";
import type { Connection } from "./types";
import {
  assertFresh,
  parseWorkspace,
  workspaceTemplate,
  WORKSPACE_LIMIT,
  type Workspace,
} from "./workspaceConfig";
import useDialogFocus from "./useDialogFocus";
export type OpenedWorkspace = { name: string; content: string };
export default function WorkspaceImport({
  onClose,
  onConnections,
  initialFile,
  initialUrl = "",
}: {
  onClose: () => void;
  onConnections: (connections: Connection[], name: string) => void;
  initialFile?: OpenedWorkspace;
  initialUrl?: string;
}) {
  const [mode, setMode] = useState<"file" | "url">(initialUrl ? "url" : "file");
  const [url, setUrl] = useState(initialUrl),
    [token, setToken] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null),
    [source, setSource] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [statuses, setStatuses] = useState<
    Record<
      string,
      { state: "connecting" | "connected" | "failed"; message?: string }
    >
  >({});
  const successful = useRef(new Set<string>()),
    locked = useRef(false),
    initial = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    if (!locked.current) onClose();
  }, [onClose]);
  useDialogFocus(true, "[aria-labelledby=workspace-import-title]", close);
  function load(content: string, label: string) {
    const parsed = parseWorkspace(content);
    setWorkspace(parsed);
    setSource(label);
    setStatuses({});
    successful.current.clear();
    setError("");
  }
  useEffect(() => {
    if (initial.current) return;
    initial.current = true;
    if (initialFile) {
      try {
        load(initialFile.content, initialFile.name);
      } catch (e) {
        setError((e as Error).message);
      }
    } else if (initialUrl) {
      void fetchConfig();
    }
  }, [initialFile, initialUrl]);
  async function choose(file: File) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (file.size > WORKSPACE_LIMIT)
        throw Error("Workspace files must be at most 256 KB.");
      const bytes = await file.arrayBuffer();
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      load(content, file.name);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "The file must contain UTF-8 JSON or YAML."
          : (e as Error).message,
      );
    } finally {
      locked.current = false;
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  async function fetchConfig() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const content = await call<string>("fetch_workspace_config", {
        url: url.trim(),
        bearerToken: token,
      });
      load(content, new URL(url.trim()).host);
      setToken("");
    } catch (e) {
      setError(String(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function connectAll() {
    if (!workspace || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const added: Connection[] = [];
    try {
      for (const entry of workspace.connections) {
        if (successful.current.has(entry.id)) continue;
        setStatuses((s) => ({ ...s, [entry.id]: { state: "connecting" } }));
        try {
          assertFresh(entry);
          const result = await call<{ id: string; buckets: string[] }>(
            "connect_workspace_entry",
            {
              config: {
                expiresAt: entry.expiresAt,
                endpoint: entry.endpoint,
                region: entry.region,
                accessKey: entry.accessKey,
                secretKey: entry.secretKey,
                sessionToken: entry.sessionToken,
                pathStyle: entry.pathStyle,
                allowInsecure: entry.allowInsecure,
                bucket: entry.bucket,
              },
              buckets: entry.buckets,
            },
          );
          added.push({
            id: result.id,
            buckets: result.buckets,
            name: entry.name,
            provider: entry.provider,
            region: entry.region,
            endpoint: entry.endpoint,
          });
          successful.current.add(entry.id);
          setStatuses((s) => ({ ...s, [entry.id]: { state: "connected" } }));
        } catch (e) {
          setStatuses((s) => ({
            ...s,
            [entry.id]: { state: "failed", message: String(e) },
          }));
        }
      }
      if (added.length) onConnections(added, workspace.name);
      if (successful.current.size === workspace.connections.length) {
        setWorkspace(null);
        onClose();
      } else
        setError(
          "Some connections could not be opened. Successful connections are available in the sidebar. Retry the failed connections or load an updated configuration.",
        );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function downloadTemplate() {
    const objectUrl = URL.createObjectURL(
      new Blob([workspaceTemplate], { type: "application/yaml" }),
    );
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = "workspace.3am";
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  const hasSuccess = successful.current.size > 0;
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
    >
      <section
        className="workspace-import"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-import-title"
      >
        <header className="workspace-import-header">
          <div>
            <span className="eyebrow">3am_S3Dock workspace</span>
            <h2 id="workspace-import-title">
              {workspace ? "Connect your workspace" : "Import workspace"}
            </h2>
            <p>
              {workspace
                ? "Review the storage destinations, then connect all configured buckets."
                : "One .3am file. All your storage connections."}
            </p>
          </div>
          <button
            className="icon-button"
            disabled={busy}
            aria-label="Close workspace import"
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        {!workspace ? (
          <>
            <div
              className="workspace-source-tabs"
              role="tablist"
              aria-label="Workspace source"
            >
              <button
                role="tab"
                aria-selected={mode === "file"}
                disabled={busy}
                onClick={() => {
                  setMode("file");
                  setError("");
                }}
              >
                <FileUp size={17} />
                From file
              </button>
              <button
                role="tab"
                aria-selected={mode === "url"}
                disabled={busy}
                onClick={() => {
                  setMode("url");
                  setError("");
                }}
              >
                <Link2 size={17} />
                From URL
              </button>
            </div>
            {mode === "file" ? (
              <div
                className="workspace-file-drop"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files.length === 1)
                    void choose(e.dataTransfer.files[0]);
                  else setError("Import one workspace file at a time.");
                }}
              >
                <FileUp size={32} />
                <h3>Open a .3am workspace</h3>
                <p>
                  Drop a file here or choose one from your computer.
                  <br />
                  JSON and YAML are supported, up to 256 KB.
                </p>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".3am,.json,.yaml,.yml"
                  aria-label="Workspace configuration file"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void choose(f);
                  }}
                />
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {busy ? "Reading…" : "Choose file"}
                </button>
              </div>
            ) : (
              <form
                className="workspace-url-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void fetchConfig();
                }}
              >
                <label>
                  Configuration URL
                  <input
                    autoFocus
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://your-api.example.com/dock/workspace"
                    required
                    disabled={busy}
                  />
                </label>
                <label>
                  Bearer token <span>optional</span>
                  <input
                    type="password"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="For authenticated configuration APIs"
                    disabled={busy}
                  />
                </label>
                <p>
                  The API should return a JSON or YAML workspace document. HTTPS
                  is required; redirects are not followed.
                </p>
                <button
                  className="button primary"
                  disabled={busy || !url.trim() || !native}
                  type="submit"
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Download size={16} />
                  )}
                  Fetch configuration
                </button>
                {!native && <p>URL imports require the desktop app.</p>}
              </form>
            )}
            <div className="workspace-template">
              <span>Setting up a workspace for your team?</span>
              <button onClick={downloadTemplate} disabled={busy}>
                <Download size={14} />
                Download .3am template
              </button>
            </div>
          </>
        ) : (
          <div className="workspace-review">
            <div className="workspace-review-title">
              <strong>{workspace.name}</strong>
              <span>
                {workspace.connections.length} connections ·{" "}
                {workspace.connections.reduce(
                  (n, c) => n + c.buckets.length,
                  0,
                )}{" "}
                buckets
              </span>
              <small>Imported from {source}</small>
            </div>
            <div className="workspace-connection-list">
              {workspace.connections.map((c) => (
                <article key={c.id}>
                  <div>
                    <strong>{c.name}</strong>
                    <span>
                      {c.provider} · {c.region}
                    </span>
                    {statuses[c.id]?.state === "connecting" ? (
                      <LoaderCircle size={17} className="spin" />
                    ) : statuses[c.id]?.state === "connected" ? (
                      <CheckCircle2 size={17} />
                    ) : statuses[c.id]?.state === "failed" ? (
                      <AlertCircle size={17} />
                    ) : null}
                  </div>
                  <code>{c.endpoint}</code>
                  <div className="workspace-buckets">
                    {c.buckets.map((b) => (
                      <span key={b}>{b}</span>
                    ))}
                  </div>
                  <small>
                    {c.expiresAt
                      ? `Credentials expire ${new Date(c.expiresAt).toLocaleString()}`
                      : "Credentials supplied in configuration"}
                    {c.allowInsecure ? " · HTTP explicitly enabled" : ""}
                  </small>
                  {statuses[c.id]?.message && (
                    <p role="alert" className="workspace-entry-error">
                      {statuses[c.id].message}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
        {error && (
          <div className="notice workspace-import-error" role="alert">
            {error}
          </div>
        )}
        <div className="workspace-privacy">
          <LockKeyhole size={14} />
          <p>
            Credentials and API tokens stay in memory for this session. Only the
            listed buckets are opened. Your storage provider’s permissions
            determine access.
          </p>
        </div>
        <footer>
          <button className="button" disabled={busy} onClick={close}>
            {hasSuccess ? "Done" : "Cancel"}
          </button>
          {workspace && (
            <>
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  setWorkspace(null);
                  setStatuses({});
                  successful.current.clear();
                  setError("");
                }}
              >
                <ArrowLeft size={14} />
                Choose another source
              </button>
              <button
                className="button primary"
                disabled={busy || !native}
                onClick={() => void connectAll()}
              >
                {busy ? (
                  <>
                    <LoaderCircle size={15} className="spin" />
                    Connecting…
                  </>
                ) : hasSuccess ? (
                  "Retry failed connections"
                ) : (
                  "Connect workspace"
                )}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
