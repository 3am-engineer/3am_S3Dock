import { useEffect, useRef, useState, useCallback } from "react";
import { CopyPlus, FolderPlus, Pencil, Trash2 } from "lucide-react";
import type { ObjectEntry } from "./types";
import type { PaneLocation } from "./paneLocation";
import { locationLabel } from "./paneLocation";
import { Channel } from "@tauri-apps/api/core";
import { call } from "./api";
import FileIcon from "./FileIcon";
import useDialogFocus from "./useDialogFocus";
export type PaneAction = "folder" | "delete" | "rename" | "duplicate";

function initialName(action: PaneAction, entry?: ObjectEntry) {
  if (!entry || action === "delete") return "";
  if (action !== "duplicate") return entry.name;
  const dot = entry.name.lastIndexOf(".");
  const end = dot > 0 ? dot : entry.name.length;
  return entry.name.slice(0, end) + " copy" + entry.name.slice(end);
}

export default function PaneActions({
  action,
  location,
  selected,
  paneId,
  onClose,
  onDone,
  onRefresh,
  onFolderRenamed,
}: {
  action: PaneAction;
  location: PaneLocation;
  selected: ObjectEntry[];
  paneId: string;
  onClose: () => void;
  onDone: (message: string) => void;
  onRefresh: () => void;
  onFolderRenamed: (prefix: string, newPrefix: string) => void;
}) {
  const entry = selected[0];
  const changing = action === "rename" || action === "duplicate";
  const title = action === "rename" ? "Rename" : "Duplicate";
  const Icon = {
    folder: FolderPlus,
    delete: Trash2,
    rename: Pencil,
    duplicate: CopyPlus,
  }[action];
  const [name, setName] = useState(() => initialName(action, entry)),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(""),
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
    if (executing.current) return;
    executing.current = true;
    setBusy(true);
    setError("");
    try {
      if (action !== "delete") {
        if (
          !name.trim() ||
          /[\/\\\x00-\x1f]/.test(name) ||
          [".", ".."].includes(name.trim())
        )
          throw Error("Enter a name without slashes or control characters.");
        if (changing) {
          const args = { action, name: name.trim() };
          if (location.kind === "remote" && entry.isFolder) {
            const updates = new Channel<string>();
            updates.onmessage = setProgress;
            setProgress("Checking folder contents…");
            await call("rename_remote_folder", {
              connectionId: location.connectionId,
              bucket: location.bucket,
              prefix: entry.key,
              name: args.name,
              updates,
            });
            onFolderRenamed(entry.key, location.prefix + args.name + "/");
          } else if (location.kind === "remote")
            await call("change_remote_file", {
              ...args,
              connectionId: location.connectionId,
              bucket: location.bucket,
              key: entry.key,
              etag: entry.etag,
            });
          else if (location.kind === "local" && location.root)
            await call("change_local_entry", {
              ...args,
              rootId: location.root.id,
              relative: entry.key,
            });
          else throw Error("Choose a location first.");
          onDone(
            action === "rename"
              ? `Renamed to ${args.name}`
              : `Created ${args.name}`,
          );
        } else {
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
        }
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
      onRefresh();
      onClose();
    } catch (e) {
      // A bucket copy can succeed even when the subsequent delete fails.
      if (changing && location.kind === "remote") onRefresh();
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
          <Icon size={24} />
        </div>
        <h2 id={`${paneId}-action-title`}>
          {action === "folder"
            ? "Create a folder"
            : changing
              ? `${title} “${entry.name}”`
              : selected.length === 1
                ? `Delete “${selected[0].name}”?`
                : `Delete ${selected.length} selected items?`}
        </h2>
        <p>
          {action === "delete" ? "Remove from" : "In"} {locationLabel(location)}
        </p>
        {action === "rename" && location.kind === "remote" && (
          <p>
            {entry.isFolder
              ? "S3Dock copies all files and subfolders and verifies the full folder before removing originals. Use an unused folder name."
              : "S3Dock copies the file, verifies the copy, then removes the original."}{" "}
            Previous versions stay under the old name.
          </p>
        )}
        {action !== "delete" ? (
          <label>
            {changing ? "New name" : "Folder name"}
            <input
              autoFocus
              onFocus={(e) => {
                if (!changing) return;
                const dot = name.lastIndexOf(".");
                e.target.setSelectionRange(
                  0,
                  !entry.isFolder && dot > 0 ? dot : name.length,
                );
              }}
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
        {busy && progress && <p role="status">{progress}</p>}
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
              (changing && (!name.trim() || name.trim() === entry.name)) ||
              (action === "delete" && (!plan || !plan.objectCount))
            }
          >
            {busy
              ? "Working…"
              : action === "folder"
                ? "Create folder"
                : changing
                  ? title
                  : selected.length === 1
                    ? `Delete ${selected[0].name}`
                    : "Delete selected items"}
          </button>
        </footer>
      </form>
    </div>
  );
}
