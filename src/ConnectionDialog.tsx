import { useState } from "react";
import {
  X,
  ShieldCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  Link2,
  Check,
  TriangleAlert,
} from "lucide-react";
import type { Connection, ConnectionConfig, Provider } from "./types";
import { call, native } from "./api";
import { providers, defaults, parseConnectionJson } from "./connectionConfig";
import ConnectionImport, { type ConnectionMode } from "./ConnectionImport";
export { providers } from "./connectionConfig";
export { default as ProviderIcon } from "./ProviderIcon";
import ProviderIcon from "./ProviderIcon";
export default function ConnectionDialog({
  initial,
  initialMode = "form",
  onClose,
  onConnect,
}: {
  initial?: Provider;
  initialMode?: ConnectionMode;
  onClose: () => void;
  onConnect: (connection: Connection) => void;
}) {
  const [provider, setProvider] = useState<Provider>(initial || "AWS S3");
  const [mode, setMode] = useState<ConnectionMode>(initialMode);
  const [json, setJson] = useState("");
  const [name, setName] = useState("");
  const [region, setRegion] = useState(defaults[initial || "AWS S3"].region);
  const [endpoint, setEndpoint] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [bucket, setBucket] = useState("");
  const [pathStyle, setPathStyle] = useState(true);
  const [allowInsecure, setAllowInsecure] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const placeholders: Record<Provider, string> = {
    "AWS S3": `https://s3.${region}.amazonaws.com`,
    "Cloudflare R2": "https://<account-id>.r2.cloudflarestorage.com",
    MinIO: "http://localhost:9000",
    "Backblaze B2": "https://s3.us-west-004.backblazeb2.com",
    "DigitalOcean Spaces": "https://nyc3.digitaloceanspaces.com",
    "Custom endpoint": "https://storage.example.com",
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError("");
    const url =
      endpoint.trim() || (provider === "AWS S3" ? placeholders[provider] : "");
    const config: ConnectionConfig = {
      endpoint: url,
      region: region.trim(),
      accessKey: accessKey.trim(),
      secretKey,
      sessionToken,
      pathStyle,
      allowInsecure,
      bucket: bucket.trim(),
    };
    try {
      const imported = mode === "json" ? parseConnectionJson(json) : null;
      const finalConfig = imported
        ? (({ name, provider, ...rest }) => rest)(imported)
        : config;
      const r = await call<{ id: string; buckets: string[] }>("connect", {
        config: finalConfig,
      });
      setJson("");
      setSecretKey("");
      setSessionToken("");
      onConnect({
        id: r.id,
        buckets: r.buckets,
        name: imported?.name || name.trim() || provider,
        provider: imported?.provider || provider,
        region: finalConfig.region,
        endpoint: finalConfig.endpoint,
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onKeyDown={(e) => {
        if (pending && e.key === "Escape") e.stopPropagation();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <section
        className="connection-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-title"
      >
        <div className="modal-title">
          <div>
            <div className="eyebrow">YOUR STORAGE, CONNECTED</div>
            <h2 id="connect-title">Add a connection</h2>
            <p>One familiar workspace. Any S3-compatible provider.</p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            disabled={pending}
            aria-label="Close connection dialog"
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="connection-modes"
          role="tablist"
          aria-label="Connection method"
        >
          {(
            [
              ["form", "Connection details"],
              ["json", "Connection JSON"],
              ["snippets", "Setup snippets"],
            ] as const
          ).map(([value, label]) => (
            <button
              role="tab"
              aria-selected={mode === value}
              disabled={pending}
              key={value}
              onClick={() => {
                setMode(value);
                setError("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="connection-fields">
            <div className="provider-grid">
              {providers.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`provider-card ${provider === p ? "selected" : ""}`}
                  onClick={() => {
                    setProvider(p);
                    setEndpoint("");
                    setRegion(
                      p === "Cloudflare R2"
                        ? "auto"
                        : p === "DigitalOcean Spaces"
                          ? "nyc3"
                          : p === "Backblaze B2"
                            ? "us-west-004"
                            : "us-east-1",
                    );
                  }}
                >
                  <ProviderIcon provider={p} />
                  <span>{p}</span>
                  {provider === p && <Check size={14} />}
                </button>
              ))}
            </div>
            {mode === "form" ? (
              <>
                <label>
                  Connection name
                  <input
                    autoFocus
                    placeholder="e.g. Production assets"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                  />
                </label>
                <div className="form-row">
                  <label className="wide-field">
                    Endpoint URL
                    <input
                      type="url"
                      required={provider !== "AWS S3"}
                      placeholder={placeholders[provider]}
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                      spellCheck={false}
                    />
                  </label>
                  <label>
                    Region
                    <input
                      required
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      spellCheck={false}
                    />
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    Access key ID
                    <input
                      required
                      autoComplete="off"
                      value={accessKey}
                      onChange={(e) => setAccessKey(e.target.value)}
                      placeholder="Your access key"
                      spellCheck={false}
                    />
                  </label>
                  <label>
                    Secret access key
                    <div className="secret-field">
                      <input
                        type={showSecret ? "text" : "password"}
                        required
                        autoComplete="new-password"
                        value={secretKey}
                        onChange={(e) => setSecretKey(e.target.value)}
                        placeholder="Your secret key"
                      />
                      <button
                        type="button"
                        aria-label={
                          showSecret ? "Hide secret key" : "Show secret key"
                        }
                        onClick={() => setShowSecret(!showSecret)}
                      >
                        {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    Bucket <span className="optional">optional</span>
                    <input
                      value={bucket}
                      onChange={(e) => setBucket(e.target.value)}
                      placeholder="For bucket-scoped credentials"
                      spellCheck={false}
                    />
                  </label>
                  <label>
                    Session token <span className="optional">optional</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={sessionToken}
                      onChange={(e) => setSessionToken(e.target.value)}
                      placeholder="Temporary AWS credentials"
                    />
                  </label>
                </div>
                <div className="advanced-options">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={pathStyle}
                      onChange={(e) => setPathStyle(e.target.checked)}
                    />
                    Path-style addressing
                  </label>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={allowInsecure}
                      onChange={(e) => setAllowInsecure(e.target.checked)}
                    />
                    Allow HTTP (trusted endpoints only)
                  </label>
                </div>
              </>
            ) : (
              <ConnectionImport
                provider={provider}
                mode={mode}
                json={json}
                setJson={setJson}
                onUseJson={() => {
                  setMode("json");
                  setError("");
                }}
              />
            )}
          </fieldset>
          <div className="security-note">
            <ShieldCheck size={18} />
            <span>
              Credentials stay in this app’s memory. They are cleared when you
              disconnect or quit.
            </span>
          </div>
          {!native && (
            <div className="notice">
              <TriangleAlert size={16} />
              Live connections are available in the Tauri desktop app.
            </div>
          )}
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <footer className="modal-footer">
            <button
              type="button"
              className="button"
              onClick={onClose}
              disabled={pending}
            >
              Cancel
            </button>
            <button
              className="button primary"
              disabled={
                pending ||
                mode === "snippets" ||
                (mode === "json" && !json.trim())
              }
            >
              {pending ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Link2 size={16} />
              )}{" "}
              {pending ? "Connecting…" : "Connect to storage"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
