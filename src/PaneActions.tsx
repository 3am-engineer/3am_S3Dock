import { useEffect, useRef, useState, useCallback } from "react";
import { FolderPlus, Trash2 } from "lucide-react";
import type { ObjectEntry } from "./types";
import type { PaneLocation } from "./paneLocation";
import { locationLabel } from "./paneLocation";
import { call } from "./api";
import FileIcon from "./FileIcon";
import useDialogFocus from "./useDialogFocus";
export default function PaneActions({
  action,
  location,
  selected,
  paneId,
  onClose,
  onDone,
}: {
  action: "folder" | "delete";
  location: PaneLocation;
  selected: ObjectEntry[];
  paneId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [preparing, setPreparing] = useState(action === "delete"),
    [plan, setPlan] = useState<{
      id: string;
      objectCount: number;
      fileCount: number;
      folderCount: number;
    } | null>(null);
  const executing = useRef(false),
    planRef = useRef<string | null>(null);
  const close = useCallback(() => {
    if (!executing.current) onClose();
  }, [onClose]);
  useDialogFocus(true, `#${paneId}-action`, close);
  useEffect(() => {
    let alive = true;
    if (action !== "delete" || location.kind !== "remote") return;
    void call<typeof plan>("prepare_delete", {
      connectionId: location.connectionId,
      bucket: location.bucket,
      selected: selected.map(({ key, isFolder }) => ({ key, isFolder })),
    })
      .then((p) => {
        if (alive) {
          planRef.current = p?.id || null;
          setPlan(p);
        } else if (p) void call("discard_delete", { planId: p.id });
      })
      .catch((e) => {
        if (alive) setError(String(e));
      })
      .finally(() => {
        if (alive) setPreparing(false);
      });
    return () => {
      alive = false;
      if (planRef.current && !executing.current)
        void call("discard_delete", { planId: planRef.current }).catch(
          () => {},
        );
    };
  }, []);
  async function execute() {
    executing.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "folder") {
        if (
          !name.trim() ||
          /[\/\\\x00-\x1f]/.test(name) ||
          [".", ".."].includes(name.trim())
        )
          throw Error(
            "Enter a folder name without slashes or control characters.",
          );
        if (location.kind === "remote")
          await call("create_folder", {
            connectionId: location.connectionId,
            bucket: location.bucket,
            prefix: location.prefix,
            name: name.trim(),
          });
        else if (location.kind === "local" && location.root)
          await call("create_local_folder", {
            rootId: location.root.id,
            relative: location.relative,
            name: name.trim(),
          });
        onDone("Folder created");
      } else if (plan) {
        const result = await call<{ deleted: number; failed: string[] }>(
          "execute_delete",
          { planId: plan.id },
        );
        planRef.current = null;
        onDone(
          `${result.deleted} deleted${result.failed.length ? ` · ${result.failed.length} failed: ${result.failed.slice(0, 3).join("; ")}` : ""}`,
        );
      }
      onClose();
    } catch (e) {
      setError(String(e));
      if (action === "delete") {
        setPlan(null);
        planRef.current = null;
      }
    } finally {
      executing.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <form
        className={`small-modal ${action === "delete" ? "delete-modal" : ""}`}
        id={`${paneId}-action`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${paneId}-action-title`}
        onSubmit={(e) => {
          e.preventDefault();
          void execute();
        }}
      >
        <div className={`modal-symbol ${action === "delete" ? "danger" : ""}`}>
          {action === "delete" ? (
            <Trash2 size={24} />
          ) : (
            <FolderPlus size={24} />
          )}
        </div>
        <h2 id={`${paneId}-action-title`}>
          {action === "folder"
            ? "Create a folder"
            : selected.length === 1
              ? `Delete “${selected[0].name}”?`
              : `Delete ${selected.length} selected items?`}
        </h2>
        <p>
          {action === "folder" ? "In" : "Remove from"} {locationLabel(location)}
        </p>
        {action === "folder" ? (
          <label>
            Folder name
            <input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </label>
        ) : (
          <>
            <ul className="delete-list">
              {selected.map((e) => (
                <li key={e.key}>
                  <FileIcon object={e} />
                  <div>
                    <strong>{e.name}</strong>
                    <small>{e.key}</small>
                  </div>
                </li>
              ))}
            </ul>
            <p>
              {preparing
                ? "Reviewing folder contents…"
                : plan
                  ? `${plan.fileCount} files and ${plan.objectCount - plan.fileCount} folder markers will be removed.`
                  : ""}
            </p>
            <p>
              Recovery depends on your provider’s versioning settings. Files
              added after this review are not included.
            </p>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className={`button ${action === "delete" ? "destructive" : "primary"}`}
            disabled={
              busy ||
              preparing ||
              (action === "delete" && (!plan || !plan.objectCount))
            }
          >
            {busy
              ? "Working…"
              : action === "folder"
                ? "Create folder"
                : selected.length === 1
                  ? `Delete ${selected[0].name}`
                  : "Delete selected items"}
          </button>
        </footer>
      </form>
    </div>
  );
}
