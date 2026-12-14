import { listen } from "@tauri-apps/api/event";
import type { Transfer } from "./types";
import { copyProgress } from "./copyProgress";
import {
  createContext,
  useContext,
  useRef,
  useCallback,
  useState,
  type ReactNode,
  type DragEvent,
} from "react";
import { ArrowLeftRight, LoaderCircle, X } from "lucide-react";
import useDialogFocus from "./useDialogFocus";
import { call } from "./api";
import { formatBytes } from "./utils";
export type RemoteLocation = {
  connectionId: string;
  bucket: string;
  prefix: string;
};
export type LocalLocation = { rootId: string; relative: string };
export type Source =
  | ({ kind: "local"; selected: string[] } & LocalLocation)
  | ({
      kind: "remote";
      selected: { key: string; isFolder: boolean }[];
    } & RemoteLocation);
export type Destination =
  ({ kind: "local" } & LocalLocation) | ({ kind: "remote" } & RemoteLocation);
type Plan = {
  id: string;
  fileCount: number;
  folderCount: number;
  totalBytes: number;
  skipped: number;
  destination: string;
  direction: "upload" | "download" | "copy" | "local";
};
const MIME = "application/x-s3dock-copy";
const Context = createContext<{
  drag: Source | null;
  busy: boolean;
  revision: number;
  refreshPanes: () => void;
  start: (e: DragEvent, source: Source) => void;
  end: () => void;
  over: (e: DragEvent, kind: "local" | "remote") => void;
  drop: (e: DragEvent, target: Destination) => void;
  copy: (source: Source, target: Destination) => Promise<void>;
}>(null!);
export const useExplorerTransfers = () => useContext(Context);
export default function ExplorerTransfers({
  children,
}: {
  children: ReactNode;
}) {
  const [drag, setDrag] = useState<Source | null>(null),
    dragRef = useRef<Source | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [active, setActive] = useState<Plan | null>(null);
  const [fileProgress, setFileProgress] = useState<Record<string, Transfer>>(
    {},
  );
  const [minimized, setMinimized] = useState(false);
  const progress = copyProgress(fileProgress, active?.totalBytes || 0);
  const [revision, setRevision] = useState(0),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const end = () => {
    dragRef.current = null;
    setDrag(null);
  };
  async function copy(source: Source, target: Destination) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (source.kind === "local" && target.kind === "local") {
        const p = await call<Omit<Plan, "direction">>("prepare_local_copy", {
          source: { rootId: source.rootId, relative: source.relative },
          destination: { rootId: target.rootId, relative: target.relative },
          selected: source.selected,
        });
        setPlan({ ...p, direction: "local" });
      } else if (source.kind === "local" && target.kind === "remote") {
        const p = await call<Omit<Plan, "direction">>("prepare_local_upload", {
          rootId: source.rootId,
          current: source.relative,
          selected: source.selected,
          connectionId: target.connectionId,
          bucket: target.bucket,
          prefix: target.prefix,
        });
        setPlan({ ...p, direction: "upload" });
      } else if (source.kind === "remote" && target.kind === "remote") {
        const p = await call<Omit<Plan, "direction">>("prepare_remote_copy", {
          source: {
            connectionId: source.connectionId,
            bucket: source.bucket,
            prefix: source.prefix,
          },
          destination: {
            connectionId: target.connectionId,
            bucket: target.bucket,
            prefix: target.prefix,
          },
          selected: source.selected,
        });
        setPlan({ ...p, direction: "copy" });
      } else if (source.kind === "remote" && target.kind === "local") {
        const p = await call<Omit<Plan, "direction">>(
          "prepare_remote_download",
          {
            connectionId: source.connectionId,
            bucket: source.bucket,
            prefix: source.prefix,
            selected: source.selected,
            rootId: target.rootId,
            relative: target.relative,
          },
        );
        setPlan({ ...p, direction: "download" });
      }
    } catch (e) {
      setError(String(e));
      lock.current = false;
    } finally {
      setBusy(false);
    }
  }
  const cancel = useCallback(async () => {
    if (!plan || busy) return;
    await call(
      plan.direction === "local"
        ? "discard_local_copy"
        : plan.direction === "copy"
          ? "discard_remote_copy"
          : plan.direction === "upload"
            ? "discard_local_upload"
            : "discard_remote_download",
      { planId: plan.id },
    ).catch(() => {});
    setPlan(null);
    lock.current = false;
  }, [plan, busy]);
  useDialogFocus(!!plan, "[aria-labelledby=copy-title]", cancel);
  async function execute() {
    if (!plan || busy) return;
    const currentPlan = plan;
    setBusy(true);
    setPlan(null);
    setActive(currentPlan);
    setFileProgress({});
    setMinimized(false);
    let unlisten: (() => void) | undefined;
    try {
      // Subscribe before starting the command so even small files report progress.
      unlisten = await listen<{ planId: string; transfer: Transfer }>(
        "copy-transfer",
        ({ payload }) => {
          if (payload.planId !== currentPlan.id) return;
          setFileProgress((previous) => ({
            ...previous,
            [payload.transfer.id]: payload.transfer,
          }));
        },
      );
      const r = await call<{
        copied: number;
        skipped: number;
        failed: string[];
      }>(
        currentPlan.direction === "local"
          ? "execute_local_copy"
          : currentPlan.direction === "copy"
            ? "execute_remote_copy"
            : currentPlan.direction === "upload"
              ? "execute_local_upload"
              : "execute_remote_download",
        { planId: currentPlan.id },
      );
      setMessage(
        `${r.copied} items copied · ${r.skipped} skipped${r.failed.length ? ` · ${r.failed.length} failed` : ""}`,
      );
      if (r.failed.length) setError(r.failed.slice(0, 5).join("\n"));
    } catch (e) {
      setError(String(e));
    } finally {
      unlisten?.();
      setActive(null);
      setBusy(false);
      setPlan(null);
      lock.current = false;
      setRevision((v) => v + 1);
    }
  }
  return (
    <Context.Provider
      value={{
        drag,
        busy,
        revision,
        refreshPanes: () => setRevision((v) => v + 1),
        end,
        copy,
        start(e, source) {
          if (lock.current) {
            e.preventDefault();
            return;
          }
          dragRef.current = source;
          setDrag(source);
          e.dataTransfer.setData(MIME, "copy");
          e.dataTransfer.effectAllowed = "copy";
        },
        over(e, _kind) {
          if (
            !lock.current &&
            dragRef.current &&
            e.dataTransfer.types.includes(MIME)
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        },
        drop(e, target) {
          const source = dragRef.current;
          if (!source) return;
          e.preventDefault();
          e.stopPropagation();
          end();
          void copy(source, target);
        },
      }}
    >
      {children}
      {(message || error) && (
        <div
          className={`copy-feedback ${error ? "has-error" : ""}`}
          role={error ? "alert" : "status"}
        >
          <div>
            {message}
            {error && <p>{error}</p>}
          </div>
          <button
            className="icon-button"
            aria-label="Dismiss copy result"
            onClick={() => {
              setError("");
              setMessage("");
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {busy && !plan && !active && (
        <div className="copy-feedback" role="status">
          <LoaderCircle size={16} className="spin" />
          Preparing copy…
        </div>
      )}
      {active && (
        <section
          className="copy-feedback copy-progress"
          aria-label="Copy progress"
        >
          <header>
            <ArrowLeftRight size={17} />
            <strong>
              Copying{" "}
              {active.direction === "download" || active.direction === "local"
                ? "to local folder"
                : active.direction === "copy"
                  ? "between buckets"
                  : "to bucket"}
            </strong>
            <button
              className="icon-button"
              aria-label={
                minimized ? "Expand copy progress" : "Minimize copy progress"
              }
              onClick={() => setMinimized((v) => !v)}
            >
              {minimized ? "+" : "−"}
            </button>
          </header>
          <progress
            aria-label="Bytes copied"
            max={100}
            value={active.totalBytes > 0 ? progress.percent : undefined}
          />
          <p role="status">
            {formatBytes(progress.bytes)} / {formatBytes(active.totalBytes)} ·{" "}
            {progress.percent}%
          </p>
          {!minimized && (
            <>
              <p title={progress.current || active.destination}>
                {progress.current || "Checking destinations…"}
              </p>
              <small>
                {progress.completed} copied · {progress.skipped} skipped ·{" "}
                {progress.failed} failed · {active.fileCount} files,{" "}
                {active.folderCount} folders total
              </small>
              <p title={active.destination}>{active.destination}</p>
              <small>You can keep browsing while the copy runs.</small>
            </>
          )}
        </section>
      )}
      {plan && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") void cancel();
          }}
        >
          <section
            className="small-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="copy-title"
          >
            <div className="modal-symbol">
              <ArrowLeftRight size={24} />
            </div>
            <h2 id="copy-title">
              Copy{" "}
              {plan.direction === "download" || plan.direction === "local"
                ? "to local folder"
                : plan.direction === "copy"
                  ? "to another bucket"
                  : "to bucket"}
            </h2>
            <p>
              {plan.fileCount} files · {plan.folderCount} folders ·{" "}
              {formatBytes(plan.totalBytes)}
            </p>
            <div className="copy-destination">{plan.destination}</div>
            <p>
              Folder structure and originals are preserved.{" "}
              {plan.direction === "copy"
                ? "Existing destination objects are skipped. File contents stream through this device; provider transfer charges may apply."
                : plan.direction === "download" || plan.direction === "local"
                  ? "Existing local files are skipped."
                  : "You’ll be asked before replacing existing objects."}
            </p>
            {plan.skipped > 0 && (
              <p>{plan.skipped} hidden or unsupported entries skipped.</p>
            )}
            <footer className="modal-footer">
              <button
                autoFocus
                className="button"
                disabled={busy}
                onClick={() => void cancel()}
              >
                Cancel
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void execute()}
              >
                {busy ? "Copying…" : "Start copy"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </Context.Provider>
  );
}
