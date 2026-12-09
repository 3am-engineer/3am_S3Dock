import { useRef, useState } from "react";
import {
  Copy,
  Check,
  FileJson,
  Terminal,
  Upload,
  ShieldCheck,
} from "lucide-react";
import { copyText } from "./api";
import {
  connectionSnippet,
  connectionTemplate,
  type SnippetKind,
} from "./connectionConfig";
import type { Provider } from "./types";
export type ConnectionMode = "form" | "json" | "snippets";
export default function ConnectionImport({
  provider,
  mode,
  json,
  setJson,
  onUseJson,
}: {
  provider: Provider;
  mode: ConnectionMode;
  json: string;
  setJson: (s: string) => void;
  onUseJson: () => void;
}) {
  const [kind, setKind] = useState<SnippetKind>("cli");
  const [message, setMessage] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const snippet = connectionSnippet(provider, kind);
  async function copy() {
    try {
      await copyText(snippet);
      setMessage("Snippet copied");
    } catch {
      setMessage("Could not copy. Select the snippet and copy it manually.");
    }
  }
  async function readFile(f?: File) {
    if (!f) return;
    if (f.size > 65536) {
      setMessage("Choose a JSON file smaller than 64 KB.");
      return;
    }
    try {
      setJson(await f.text());
      setMessage("JSON imported. Review it before connecting.");
    } catch {
      setMessage("Could not read this file.");
    }
    if (file.current) file.current.value = "";
  }
  return mode === "json" ? (
    <div className="json-connect">
      <div className="json-heading">
        <span>
          <FileJson size={17} />
          Connection JSON
        </span>
        <div>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setJson(JSON.stringify(connectionTemplate(provider), null, 2));
              setMessage("Template inserted. Replace the placeholders.");
            }}
          >
            Insert template
          </button>
          <button
            type="button"
            className="button"
            onClick={() => file.current?.click()}
          >
            <Upload size={14} />
            Import .json
          </button>
          <input
            ref={file}
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
        </div>
      </div>
      <p>
        Paste the output of a setup snippet, or use the template below. The
        provider inside the JSON determines the connection.
      </p>
      <label className="sr-only" htmlFor="connection-json">
        Connection JSON
      </label>
      <textarea
        id="connection-json"
        autoFocus
        spellCheck={false}
        autoComplete="off"
        value={json}
        onChange={(e) => setJson(e.target.value)}
        placeholder={JSON.stringify(connectionTemplate(provider), null, 2)}
      />
      <div className="json-privacy">
        <ShieldCheck size={15} />
        <span>
          JSON contains credentials. It is kept in memory and cleared when this
          dialog closes.
        </span>
      </div>
      {message && (
        <p role="status" className="snippet-message">
          {message}
        </p>
      )}
    </div>
  ) : (
    <div className="setup-snippets">
      <div className="snippet-intro">
        <Terminal size={20} />
        <div>
          <h3>Generate your connection JSON</h3>
          <p>
            Choose a method, update the profile and endpoint, then run it in
            your terminal. Paste the JSON output into the app.
          </p>
        </div>
      </div>
      <div className="snippet-methods">
        {(
          [
            ["cli", "AWS CLI profile"],
            ["environment", "Environment variables"],
            ["python", "Python / boto3"],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            className={kind === value ? "active" : ""}
            key={value}
            onClick={() => {
              setKind(value);
              setMessage("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="code-block">
        <div>
          <span>{kind === "python" ? "Python" : "Shell · macOS / Linux"}</span>
          <button type="button" onClick={() => void copy()}>
            {message === "Snippet copied" ? (
              <Check size={14} />
            ) : (
              <Copy size={14} />
            )}
            Copy snippet
          </button>
        </div>
        <pre>
          <code>{snippet}</code>
        </pre>
      </div>
      <div className="json-privacy">
        <ShieldCheck size={15} />
        <span>
          Run locally. Output includes secret keys—paste it only into this app.
          Temporary credentials must be re-imported after expiry.
        </span>
      </div>
      {message && (
        <p role="status" className="snippet-message">
          {message}
        </p>
      )}
      <button
        type="button"
        className="button primary paste-json-button"
        onClick={onUseJson}
      >
        <FileJson size={15} />
        Paste connection JSON
      </button>
    </div>
  );
}
