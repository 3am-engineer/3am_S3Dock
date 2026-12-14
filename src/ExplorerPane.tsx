import { useCallback, useEffect, useRef, useState } from "react";
import {
  Laptop,
  Pencil,
  CopyPlus,
  ClipboardCopy,
  HardDrive,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RefreshCw,
  Search,
  LayoutGrid,
  List,
  ChevronRight,
  ArrowRightLeft,
  FolderOpen,
  FolderPlus,
  Upload,
  Trash2,
  Info,
  Eye,
  Star,
  Plus,
  LoaderCircle,
} from "lucide-react";
import type { Connection, ObjectEntry, ObjectPage } from "./types";
import { call, copyText } from "./api";
import { formatBytes, fileType, sortObjects } from "./utils";
import FileIcon from "./FileIcon";
import ProviderIcon from "./ProviderIcon";
import PaneInspector from "./PaneInspector";
import PaneActions, { type PaneAction } from "./PaneActions";
import {
  atPath,
  destination,
  locationKey,
  locationPath,
  locationLabel,
  type PaneLocation,
  type LocalRoot,
} from "./paneLocation";
import { useExplorerTransfers, type Source } from "./ExplorerTransfers";
type LocalEntry = {
  name: string;
  relativePath: string;
  isFolder: boolean;
  size: number;
};
export default function ExplorerPane({
  id,
  label,
  location,
  other,
  connections,
  active,
  onActivate,
  onLocation,
  onOtherLocation,
  onConnect,
  onImport,
  notify,
  favorites,
  onFavorite,
}: {
  id: string;
  label: string;
  location: PaneLocation;
  other: PaneLocation;
  connections: Connection[];
  active: boolean;
  onActivate: () => void;
  onLocation: (l: PaneLocation) => void;
  onOtherLocation: (l: PaneLocation) => void;
  onConnect: () => void;
  onImport: () => void;
  notify: (message: string) => void;
  favorites: string[];
  onFavorite: (id: string) => void;
}) {
  const transfer = useExplorerTransfers();
  const [entries, setEntries] = useState<ObjectEntry[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [view, setView] = useState<"grid" | "list">("grid"),
    [sort, setSort] = useState("name"),
    [ascending, setAscending] = useState(true),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [nextToken, setNextToken] = useState<string | null>(null),
    [refresh, setRefresh] = useState(0),
    [choosing, setChoosing] = useState(false),
    [uploading, setUploading] = useState(false);
  const [inspector, setInspector] = useState<{
      entry: ObjectEntry;
      location: PaneLocation;
      tab: string;
    } | null>(null),
    [action, setAction] = useState<{
      type: PaneAction;
      location: PaneLocation;
      selected: ObjectEntry[];
    } | null>(null);
  const root = useRef<LocalRoot | null>(null),
    localSaved = useRef<PaneLocation>({
      kind: "local",
      root: null,
      relative: "",
    }),
    saved = useRef<Record<string, PaneLocation>>({}),
    histories = useRef<Record<string, { paths: string[]; index: number }>>({}),
    request = useRef(0),
    searchRef = useRef<HTMLInputElement>(null);
  const sourceKey = locationKey(location),
    path = locationPath(location),
    connected =
      location.kind === "remote"
        ? connections.find((c) => c.id === location.connectionId)
        : undefined;
  const ready =
      !!destination(location) && (location.kind !== "remote" || !!connected),
    target = destination(other);
  if (location.kind === "local" && location.root) {
    root.current = location.root;
    localSaved.current = location;
  }
  saved.current[sourceKey] = location;
  const history =
    histories.current[sourceKey] ||
    (histories.current[sourceKey] = { paths: [path], index: 0 });
  useEffect(
    () => () => {
      if (root.current)
        void call("release_local_folder", { rootId: root.current.id }).catch(
          () => {},
        );
    },
    [],
  );
  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key === "k" &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [active]);
  useEffect(() => {
    setQuery("");
    setFilter("all");
  }, [sourceKey, path]);
  const fetchPage = useCallback(
    async (token: string | null = null) => {
      const generation = ++request.current;
      setLoading(true);
      setError("");
      if (!token) {
        setEntries([]);
        setSelected([]);
        setNextToken(null);
      }
      if (!ready) {
        setLoading(false);
        return;
      }
      try {
        let page: ObjectPage;
        if (location.kind === "remote")
          page = await call<ObjectPage>("list_objects", {
            connectionId: location.connectionId,
            bucket: location.bucket,
            prefix: location.prefix,
            token,
          });
        else if (location.kind === "local" && location.root) {
          const rows = await call<LocalEntry[]>("list_local_entries", {
            rootId: location.root.id,
            relative: location.relative,
          });
          page = {
            objects: rows.map((e) => ({
              key: e.relativePath,
              name: e.name,
              isFolder: e.isFolder,
              size: e.size,
              modified: "",
              storageClass: "",
              etag: "",
            })),
            nextToken: null,
          };
        } else return;
        if (generation !== request.current) return;
        setEntries((old) =>
          token
            ? [
                ...old,
                ...page.objects.filter(
                  (e) => !old.some((x) => x.key === e.key),
                ),
              ]
            : page.objects,
        );
        setNextToken(page.nextToken);
      } catch (e) {
        if (generation === request.current) setError(String(e));
      } finally {
        if (generation === request.current) setLoading(false);
      }
    },
    [sourceKey, path, ready],
  );
  useEffect(() => {
    void fetchPage();
    return () => {
      request.current++;
    };
  }, [fetchPage, refresh, transfer.revision]);
  const closeInspector = useCallback(() => setInspector(null), []),
    closeAction = useCallback(() => setAction(null), []);
  async function chooseFolder() {
    setChoosing(true);
    try {
      const next = await call<LocalRoot | null>("choose_local_folder");
      if (next) {
        const old = root.current;
        root.current = next;
        onLocation({ kind: "local", root: next, relative: "" });
        if (old)
          void call("release_local_folder", { rootId: old.id }).catch(() => {});
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setChoosing(false);
    }
  }
  function choose(value: string) {
    onActivate();
    setInspector(null);
    if (value === "local") {
      if (localSaved.current.kind === "local" && localSaved.current.root)
        onLocation(localSaved.current);
      else void chooseFolder();
    } else if (value === "connect") onConnect();
    else if (value) {
      const [connectionId, bucket] = JSON.parse(value);
      onLocation(
        saved.current[value] || {
          kind: "remote",
          connectionId,
          bucket,
          prefix: "",
        },
      );
    }
  }
  function navigate(next: string, record = true) {
    if (record && path !== next)
      histories.current[sourceKey] = {
        paths: [...history.paths.slice(0, history.index + 1), next],
        index: history.index + 1,
      };
    onLocation(atPath(location, next));
  }
  function travel(delta: number) {
    const index = history.index + delta;
    if (index >= 0 && index < history.paths.length) {
      histories.current[sourceKey] = { ...history, index };
      navigate(history.paths[index], false);
    }
  }
  function source(keys = selected): Source {
    if (location.kind === "local" && location.root)
      return {
        kind: "local",
        rootId: location.root.id,
        relative: location.relative,
        selected: keys,
      };
    if (location.kind === "remote")
      return {
        ...location,
        selected: entries
          .filter((e) => keys.includes(e.key))
          .map(({ key, isFolder }) => ({ key, isFolder })),
      };
    throw Error("Choose a source");
  }
  function drop(next = path) {
    const dest = destination(atPath(location, next));
    return {
      onDragOver: (e: React.DragEvent) => {
        if (dest) transfer.over(e, dest.kind);
      },
      onDrop: (e: React.DragEvent) => {
        if (dest) transfer.drop(e, dest);
      },
    };
  }
  function toggle(key: string) {
    setSelected((old) =>
      old.includes(key) ? old.filter((k) => k !== key) : [...old, key],
    );
  }
  const visible = sortObjects(
    entries.filter(
      (e) =>
        e.name.toLowerCase().includes(query.toLowerCase()) &&
        (filter === "all" || (filter === "folders" ? e.isFolder : !e.isFolder)),
    ),
    sort,
    ascending,
  );
  const selectedEntries = entries.filter((e) => selected.includes(e.key)),
    single =
      selectedEntries.length === 1 && !selectedEntries[0].isFolder
        ? selectedEntries[0]
        : null;
  const canChange = ready && !loading && !transfer.busy && !uploading;
  const renameEntry = selectedEntries.length === 1 ? selectedEntries[0] : null;
  function rename(entry: ObjectEntry) {
    setInspector(null);
    setAction({ type: "rename", location, selected: [entry] });
  }
  async function copyPaths() {
    try {
      const paths = selectedEntries.map((entry) => {
        if (location.kind === "remote")
          return `s3://${location.bucket}/${entry.key}`;
        if (location.kind !== "local" || !location.root)
          throw Error("Choose a local folder first.");
        const rootPath = location.root.path;
        const separator = rootPath.startsWith("/") ? "/" : "\\";
        return (
          rootPath +
          (rootPath.endsWith(separator) ? "" : separator) +
          entry.key.replaceAll("/", separator)
        );
      });
      await copyText(paths.join("\n"));
      notify(
        paths.length === 1 ? "Path copied" : `${paths.length} paths copied`,
      );
    } catch (error) {
      notify(String(error));
    }
  }
  function refreshLocation() {
    const sameFolder =
      location.kind === "local" && other.kind === "local"
        ? locationLabel(location) === locationLabel(other)
        : sourceKey === locationKey(other) && path === locationPath(other);
    if (sameFolder) transfer.refreshPanes();
    else setRefresh((v) => v + 1);
  }
  function inspect(entry: ObjectEntry, tab = "preview") {
    setInspector({ entry, location, tab });
  }
  async function upload() {
    if (location.kind !== "remote") return;
    setUploading(true);
    try {
      const n = await call<number>("upload_files", {
        connectionId: location.connectionId,
        bucket: location.bucket,
        prefix: location.prefix,
      });
      if (n) notify(`${n} files uploaded`);
      setRefresh((v) => v + 1);
    } catch (e) {
      notify(String(e));
    } finally {
      setUploading(false);
    }
  }
  const selectorValue =
    location.kind === "remote"
      ? sourceKey
      : location.kind === "local"
        ? "local"
        : "";
  const crumbs = path.split("/").filter(Boolean);
  const favorite =
    location.kind === "remote"
      ? `${location.connectionId}:${location.bucket}`
      : "";
  return (
    <section
      className={`explorer-pane ${active ? "pane-active" : ""}`}
      id={`${id}-pane`}
      aria-label={`${label} explorer`}
      onKeyDown={(e) => {
        if (
          e.key !== "F2" ||
          !canChange ||
          document.querySelector('[role="dialog"]')
        )
          return;
        const target = e.target as HTMLElement;
        if (target.matches("input:not([type=checkbox]), select, textarea"))
          return;
        const row = target.closest<HTMLElement>(".explorer-entry");
        const item = row
          ? entries.find((entry) => entry.key === row.dataset.key)
          : renameEntry;
        if (item) {
          e.preventDefault();
          rename(item);
        }
      }}
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
    >
      <header className="explorer-pane-heading">
        <span className="pane-side">{label}</span>
        {location.kind === "local" ? (
          <Laptop size={16} />
        ) : (
          <HardDrive size={16} />
        )}
        <select
          aria-label={`${label} location`}
          value={selectorValue}
          disabled={transfer.busy || choosing || uploading}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="" disabled>
            Choose local files or a bucket
          </option>
          <option value="local">Local files</option>
          {connections.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {c.buckets.map((b) => (
                <option key={b} value={JSON.stringify([c.id, b])}>
                  {c.name} · {b}
                </option>
              ))}
            </optgroup>
          ))}
          <option value="connect">＋ Connect storage…</option>
        </select>
        <button
          className="icon-button"
          aria-label={`${label} choose local folder`}
          title="Choose a local folder"
          disabled={transfer.busy || choosing}
          onClick={() => void chooseFolder()}
        >
          <FolderOpen size={17} />
        </button>
      </header>
      <div className="explorer-pane-location">
        <span>
          {location.kind === "local" ? (
            <Laptop size={16} />
          ) : connected ? (
            <ProviderIcon provider={connected.provider} size={17} />
          ) : (
            <HardDrive size={17} />
          )}
        </span>
        <div>
          <strong>
            {location.kind === "remote"
              ? location.bucket
              : location.kind === "local"
                ? location.root?.name || "Your computer"
                : "No storage connected"}
          </strong>
          <small title={locationLabel(location)}>
            {location.kind === "remote"
              ? `${connected?.provider || "Disconnected"} · ${connected?.region || ""}`
              : location.kind === "local"
                ? location.root?.path || "Choose a folder to begin"
                : "Choose a location above or connect your storage"}
          </small>
        </div>
        <button
          className="icon-button"
          aria-label={`${label} favorite bucket`}
          title="Favorite bucket"
          disabled={!favorite}
          onClick={() => onFavorite(favorite)}
        >
          <Star
            size={17}
            fill={favorites.includes(favorite) ? "currentColor" : "none"}
          />
        </button>
      </div>
      <nav
        className="explorer-pane-navigation"
        aria-label={`${label} navigation`}
      >
        <button
          className="icon-button"
          aria-label={`${label} back`}
          disabled={history.index === 0}
          onClick={() => travel(-1)}
        >
          <ArrowLeft size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} forward`}
          disabled={history.index >= history.paths.length - 1}
          onClick={() => travel(1)}
        >
          <ArrowRight size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} up`}
          disabled={!path}
          onClick={() => {
            const parts = crumbs.slice(0, -1);
            navigate(
              parts.join("/") +
                (location.kind === "remote" && parts.length ? "/" : ""),
            );
          }}
        >
          <ArrowUp size={16} />
        </button>
        <div className="explorer-breadcrumbs">
          <button disabled={!ready} onClick={() => navigate("")}>
            {location.kind === "remote"
              ? location.bucket
              : location.kind === "local"
                ? location.root?.name || "Local files"
                : "Location"}
          </button>
          {crumbs.map((name, i) => (
            <span key={i}>
              <ChevronRight size={12} />
              <button
                onClick={() =>
                  navigate(
                    crumbs.slice(0, i + 1).join("/") +
                      (location.kind === "remote" ? "/" : ""),
                  )
                }
              >
                {name}
              </button>
            </span>
          ))}
        </div>
        <button
          className="icon-button"
          aria-label={`${label} refresh`}
          disabled={!ready || loading}
          onClick={() => setRefresh((v) => v + 1)}
        >
          <RefreshCw size={16} />
        </button>
      </nav>
      <div className="explorer-pane-search">
        <Search size={16} />
        <input
          ref={searchRef}
          aria-label={`${label} search`}
          placeholder="Search this folder…"
          disabled={!ready}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label={`${label} file filter`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All types</option>
          <option value="files">Files</option>
          <option value="folders">Folders</option>
        </select>
        <button
          className={`icon-button ${view === "list" ? "active" : ""}`}
          aria-label={`${label} list view`}
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          <List size={17} />
        </button>
        <button
          className={`icon-button ${view === "grid" ? "active" : ""}`}
          aria-label={`${label} grid view`}
          aria-pressed={view === "grid"}
          onClick={() => setView("grid")}
        >
          <LayoutGrid size={17} />
        </button>
      </div>
      <div className="explorer-pane-actions">
        <span>
          {visible.length} {visible.length === 1 ? "item" : "items"}
          {selected.length ? ` · ${selected.length} selected` : ""}
        </span>
        <button
          className="icon-button"
          aria-label={`${label} preview selected file`}
          disabled={!single}
          onClick={() => single && inspect(single)}
          title="Preview"
        >
          <Eye size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} file details`}
          disabled={!single}
          onClick={() => single && inspect(single, "details")}
          title="Details"
        >
          <Info size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} upload files`}
          title={
            location.kind === "remote"
              ? "Upload files"
              : "Uploads are available in a bucket"
          }
          disabled={
            location.kind !== "remote" || !ready || uploading || transfer.busy
          }
          onClick={() => void upload()}
        >
          <Upload size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} new folder`}
          title="New folder"
          disabled={!ready || transfer.busy}
          onClick={() => setAction({ type: "folder", location, selected: [] })}
        >
          <FolderPlus size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} rename`}
          title="Rename a file or folder (F2)"
          disabled={!canChange || !renameEntry}
          onClick={() => renameEntry && rename(renameEntry)}
        >
          <Pencil size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} duplicate file`}
          title="Duplicate file"
          disabled={!canChange || !single}
          onClick={() =>
            single &&
            setAction({ type: "duplicate", location, selected: [single] })
          }
        >
          <CopyPlus size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} copy paths`}
          title={location.kind === "remote" ? "Copy S3 paths" : "Copy paths"}
          disabled={!ready || !selectedEntries.length}
          onClick={() => void copyPaths()}
        >
          <ClipboardCopy size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={`${label} delete selected`}
          title={
            location.kind === "remote"
              ? "Delete selected files and folders"
              : "Local deletion is not supported"
          }
          disabled={
            location.kind !== "remote" || !selected.length || transfer.busy
          }
          onClick={() =>
            setAction({ type: "delete", location, selected: selectedEntries })
          }
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div className="explorer-columns">
        <input
          type="checkbox"
          aria-label={`${label} select all`}
          checked={
            visible.length > 0 && visible.every((e) => selected.includes(e.key))
          }
          onChange={(e) =>
            setSelected(e.target.checked ? visible.map((e) => e.key) : [])
          }
        />
        <button
          onClick={() => {
            setSort("name");
            setAscending(sort === "name" ? !ascending : true);
          }}
        >
          Name {sort === "name" ? (ascending ? "↑" : "↓") : ""}
        </button>
        <button
          onClick={() => {
            setSort("size");
            setAscending(sort === "size" ? !ascending : true);
          }}
        >
          Size {sort === "size" ? (ascending ? "↑" : "↓") : ""}
        </button>
      </div>
      <div
        className={`explorer-pane-files ${transfer.drag && ready ? "drop-ready" : ""}`}
        {...drop()}
      >
        {error && (
          <p className="form-error pane-error" role="alert">
            {error}
          </p>
        )}
        {!ready ? (
          <div className="explorer-empty">
            <FolderOpen size={36} />
            <h3>
              {location.kind === "local"
                ? "Browse your computer"
                : "Choose a location"}
            </h3>
            <p>Open a local folder or a connected bucket in this pane.</p>
            <button
              className="button"
              disabled={choosing}
              onClick={() => void chooseFolder()}
            >
              <FolderOpen size={16} />
              Choose local folder
            </button>
            <button className="button primary" onClick={onConnect}>
              <Plus size={16} />
              Connect storage
            </button>
            <button className="button" onClick={onImport}>
              Import .3am workspace
            </button>
          </div>
        ) : !visible.length ? (
          <div className="explorer-empty">
            {loading ? (
              <LoaderCircle className="spin" size={25} />
            ) : (
              <FolderOpen size={30} />
            )}
            <p>
              {loading
                ? "Loading files…"
                : error
                  ? "Could not load this folder."
                  : query || filter !== "all"
                    ? "No matching files."
                    : "This folder is empty."}
            </p>
            {!loading && !error && <small>Drop files here to copy them.</small>}
          </div>
        ) : (
          <div className={`explorer-entries ${view}`}>
            {visible.map((entry) => (
              <div
                key={entry.key}
                data-key={entry.key}
                className={`explorer-entry ${selected.includes(entry.key) ? "selected" : ""} ${entry.isFolder ? "folder-drop-target" : ""}`}
                tabIndex={0}
                role="group"
                aria-label={entry.name}
                draggable={!transfer.busy}
                onDragStart={(e) =>
                  transfer.start(
                    e,
                    source(
                      selected.includes(entry.key) ? selected : [entry.key],
                    ),
                  )
                }
                onDragEnd={transfer.end}
                {...(entry.isFolder ? drop(entry.key) : {})}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey) toggle(entry.key);
                  else {
                    setSelected([entry.key]);
                    if (!entry.isFolder) inspect(entry);
                  }
                }}
                onDoubleClick={() => {
                  if (entry.isFolder) navigate(entry.key);
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    entry.isFolder ? navigate(entry.key) : inspect(entry);
                  } else if (e.key === " ") {
                    e.preventDefault();
                    toggle(entry.key);
                  }
                }}
              >
                <input
                  type="checkbox"
                  aria-label={`Select ${entry.name}`}
                  checked={selected.includes(entry.key)}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onChange={() => toggle(entry.key)}
                />
                <FileIcon object={entry} size={view === "grid" ? 44 : 22} />
                <strong title={entry.name}>{entry.name}</strong>
                <small>
                  {entry.isFolder ? "Folder" : formatBytes(entry.size)}
                </small>
                {view === "grid" && !entry.isFolder && (
                  <span className="entry-type">{fileType(entry.name)}</span>
                )}
                {entry.isFolder && (
                  <button
                    className="entry-open"
                    aria-label={`Open folder ${entry.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(entry.key);
                    }}
                  >
                    {view === "grid" ? "Open folder" : null}
                    <ChevronRight size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {nextToken && (
          <button
            className="button pane-load-more"
            disabled={loading}
            onClick={() => void fetchPage(nextToken)}
          >
            {loading ? "Loading…" : "Load more"}
          </button>
        )}
      </div>
      <div className="explorer-pane-status">
        <span>
          {selected.length
            ? `${selected.length} selected · ${formatBytes(selectedEntries.reduce((n, e) => n + e.size, 0))}`
            : nextToken
              ? "More files available"
              : "All loaded"}
        </span>
        <span>Click to preview · Double-click folders</span>
      </div>
      <footer className="explorer-pane-copy">
        <div>
          <strong>Copy to {label === "Left" ? "right" : "left"} pane</strong>
          <small title={locationLabel(other)}>{locationLabel(other)}</small>
        </div>
        <button
          className="button primary"
          disabled={
            !selected.length || !target || !ready || transfer.busy || loading
          }
          onClick={() => {
            if (target) void transfer.copy(source(), target);
          }}
        >
          <ArrowRightLeft size={15} />
          Copy selected
        </button>
      </footer>
      {inspector && (
        <PaneInspector
          key={inspector.entry.key + locationKey(inspector.location)}
          paneId={id}
          entry={inspector.entry}
          location={inspector.location}
          initialTab={inspector.tab}
          onRename={canChange ? () => rename(inspector.entry) : undefined}
          onClose={closeInspector}
        />
      )}
      {action && (
        <PaneActions
          paneId={id}
          action={action.type}
          location={action.location}
          selected={action.selected}
          onClose={closeAction}
          onDone={notify}
          onFolderRenamed={(prefix, newPrefix) => {
            if (
              other.kind === "remote" &&
              sourceKey === locationKey(other) &&
              other.prefix.startsWith(prefix)
            )
              onOtherLocation({
                ...other,
                prefix: newPrefix + other.prefix.slice(prefix.length),
              });
          }}
          onRefresh={refreshLocation}
        />
      )}
    </section>
  );
}
