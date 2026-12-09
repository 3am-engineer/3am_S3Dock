import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowDown,
  ArrowUp,
  ArrowRightLeft,
  ChevronDown,
  Trash2,
  LoaderCircle,
  Check,
  AlertCircle,
  SkipForward,
} from "lucide-react";
import type { Transfer } from "./types";
import { native } from "./api";
import FileIcon from "./FileIcon";
import { formatBytes } from "./utils";
export default function TransferShelf({
  onActiveChange,
}: {
  onActiveChange: (n: number) => void;
}) {
  const [items, setItems] = useState<Transfer[]>([]),
    [open, setOpen] = useState(false),
    [filter, setFilter] = useState("all");
  useEffect(() => {
    if (!native) return;
    let alive = true;
    const off = listen<Transfer>("transfer", ({ payload }) => {
      if (alive)
        setItems((old) =>
          old.some((t) => t.id === payload.id)
            ? old.map((t) => (t.id === payload.id ? payload : t))
            : [payload, ...old],
        );
    });
    return () => {
      alive = false;
      void off.then((f) => f());
    };
  }, []);
  const active = items.filter((t) => t.status === "active").length;
  useEffect(() => onActiveChange(active), [active, onActiveChange]);
  return (
    <section
      className={`transfers-panel shared-transfers ${open ? "" : "collapsed"}`}
      aria-label="Transfers"
    >
      <div className="transfers-header">
        <div>
          <button
            className="transfer-title"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            <ArrowDown size={16} />
            <strong>Transfers</strong>
            <span>{items.length}</span>
            <ChevronDown size={14} />
          </button>
          <div className="transfer-tabs">
            {["all", "active", "completed", "skipped", "failed"].map((f) => (
              <button
                key={f}
                className={filter === f ? "active" : ""}
                onClick={() => {
                  setFilter(f);
                  setOpen(true);
                }}
              >
                {f[0].toUpperCase() + f.slice(1)}{" "}
                <span>
                  {items.filter((t) => f === "all" || t.status === f).length}
                </span>
              </button>
            ))}
          </div>
        </div>
        <button
          className="clear-transfers"
          disabled={!items.some((t) => t.status !== "active")}
          onClick={() =>
            setItems((old) => old.filter((t) => t.status === "active"))
          }
        >
          <Trash2 size={13} />
          Clear finished
        </button>
      </div>
      {open && (
        <div className="transfer-list">
          {items
            .filter((t) => filter === "all" || t.status === filter)
            .map((t) => (
              <div className="transfer-row" key={t.id}>
                <div className="transfer-file">
                  <FileIcon object={{ name: t.name, isFolder: false }} />
                  <span>
                    <strong>{t.name}</strong>
                    <small>{t.key}</small>
                  </span>
                </div>
                <div className="direction">
                  {t.direction === "copy" ? (
                    <ArrowRightLeft size={15} />
                  ) : t.direction === "upload" ? (
                    <ArrowUp size={15} />
                  ) : (
                    <ArrowDown size={15} />
                  )}{" "}
                  {t.direction === "copy"
                    ? "Copy"
                    : t.direction === "upload"
                      ? "Upload"
                      : "Download"}
                </div>
                <div className="transfer-progress">
                  <span>
                    {formatBytes(t.bytes)} / {formatBytes(t.total)}
                  </span>
                  <div>
                    <i
                      style={{
                        width: `${t.total ? Math.min(100, (t.bytes / t.total) * 100) : t.status === "completed" ? 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
                <span className={`transfer-status ${t.status}`} title={t.error}>
                  {t.status === "active" ? (
                    <LoaderCircle size={13} className="spin" />
                  ) : t.status === "completed" ? (
                    <Check size={13} />
                  ) : t.status === "skipped" ? (
                    <SkipForward size={13} />
                  ) : (
                    <AlertCircle size={13} />
                  )}{" "}
                  {t.status === "active"
                    ? "Copying"
                    : t.status[0].toUpperCase() + t.status.slice(1)}
                  {t.error && <small>{t.error}</small>}
                </span>
              </div>
            ))}
          {!items.some((t) => filter === "all" || t.status === filter) && (
            <div className="transfer-empty">
              <p>
                No {filter === "all" ? "" : filter + " "}transfers. Copy files
                between panes to get started.
              </p>
            </div>
          )}
        </div>
      )}
      {!open && active > 0 && (
        <span className="sr-only">{active} active transfers</span>
      )}
    </section>
  );
}
