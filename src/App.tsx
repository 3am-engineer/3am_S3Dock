import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Layers3,
  Plus,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  HardDrive,
  Star,
  X,
  Settings2,
  FileCode2,
  Download,
  ShieldCheck,
  Keyboard,
  Cloud,
  Info,
  LogOut,
  CheckCircle2,
} from "lucide-react";
import type { Connection, Provider } from "./types";
import { call, native } from "./api";
import { providers } from "./connectionConfig";
import ConnectionDialog from "./ConnectionDialog";
import type { ConnectionMode } from "./ConnectionImport";
import WorkspaceImport from "./WorkspaceImport";
import type { OpenedWorkspace } from "./WorkspaceImport";
import { useUpdates } from "./useUpdates";
import WorkspaceExport from "./WorkspaceExport";
import BrandLogo from "./BrandLogo";
import ProviderIcon from "./ProviderIcon";
import ThemePicker from "./ThemePicker";
import FileColorSettings from "./FileColorSettings";
import ExplorerPane from "./ExplorerPane";
import TransferShelf from "./TransferShelf";
import { type PaneLocation } from "./paneLocation";
import { useExplorerTransfers } from "./ExplorerTransfers";
import useDialogFocus from "./useDialogFocus";
export default function App() {
  const transfer = useExplorerTransfers();
  const [activeTransfers, setActiveTransfers] = useState(0);
  const [connections, setConnections] = useState<Connection[]>([]),
    [left, setLeft] = useState<PaneLocation>({
      kind: "local",
      root: null,
      relative: "",
    }),
    [right, setRight] = useState<PaneLocation>({ kind: "empty" }),
    [activePane, setActivePane] = useState<"left" | "right">("right"),
    [sidebarOpen, setSidebarOpen] = useState(true),
    [leftPercent, setLeftPercent] = useState(50),
    [settings, setSettings] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [workspaceName, setWorkspaceName] = useState("My workspace"),
    [toast, setToast] = useState("");
  const [connectOpen, setConnectOpen] = useState(false),
    [connectProvider, setConnectProvider] = useState<Provider | undefined>(),
    [connectMode, setConnectMode] = useState<ConnectionMode>("form");
  const bootstrapUrl = import.meta.env.VITE_DOCK_CONFIG_URL?.trim() || "";
  const [workspaceOpen, setWorkspaceOpen] = useState(!!bootstrapUrl),
    [openedWorkspace, setOpenedWorkspace] = useState<
      OpenedWorkspace | undefined
    >();
  const workspaceRead = useRef(false),
    workspaceModalRef = useRef(workspaceOpen),
    connectTarget = useRef<"left" | "right">("right");
  workspaceModalRef.current = workspaceOpen;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("techmojo-favorites") || "[]");
    } catch {
      return [];
    }
  });
  const current = activePane === "left" ? left : right,
    tab = current.kind === "remote" ? current : undefined,
    connection = connections.find((c) => c.id === tab?.connectionId);
  const notify = useCallback((message: string) => setToast(message), []);
  const updates = useUpdates(notify);
  const closeSettings = useCallback(() => {
      if (!updates.installing) setSettings(false);
    }, [updates.installing]),
    closeConnect = useCallback(() => setConnectOpen(false), []);
  useDialogFocus(settings, ".settings-modal", closeSettings);
  useDialogFocus(connectOpen, ".connection-modal", closeConnect);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    localStorage.setItem("techmojo-favorites", JSON.stringify(favorites));
  }, [favorites]);
  useEffect(() => {
    if (!native) return;
    let alive = true;
    async function receive() {
      if (!alive || workspaceRead.current || workspaceModalRef.current) return;
      workspaceRead.current = true;
      try {
        const file = await call<OpenedWorkspace | null>(
          "take_opened_workspace",
        );
        if (file && alive) {
          setOpenedWorkspace(file);
          setWorkspaceOpen(true);
        }
      } catch (e) {
        if (alive) notify(String(e));
      } finally {
        workspaceRead.current = false;
      }
    }
    const subscribed = listen("workspace-opened", () => {
      void receive();
    });
    void subscribed.then(() => {
      if (alive) void receive();
    });
    return () => {
      alive = false;
      void subscribed.then((f) => f());
    };
  }, [notify, workspaceOpen]);
  function openConnection(
    provider?: Provider,
    mode: ConnectionMode = "form",
    target = activePane,
  ) {
    connectTarget.current = target;
    setConnectMode(mode);
    setConnectProvider(provider);
    setConnectOpen(true);
  }
  function openBucket(c: Connection, bucket: string, target = activePane) {
    (target === "left" ? setLeft : setRight)({
      kind: "remote",
      connectionId: c.id,
      bucket,
      prefix: "",
    });
    setActivePane(target);
  }
  function connected(c: Connection) {
    setConnections((old) => [...old, c]);
    setConnectOpen(false);
    if (c.buckets[0]) openBucket(c, c.buckets[0], connectTarget.current);
    else notify("Connected. No accessible buckets were returned.");
  }
  function importedWorkspace(added: Connection[], name: string) {
    setConnections((old) => [...old, ...added]);
    setWorkspaceName(name);
    if (added[0]?.buckets[0]) openBucket(added[0], added[0].buckets[0]);
    notify(`${added.length} storage connections opened from ${name}`);
  }
  async function disconnectCurrent() {
    if (!connection) return;
    if (transfer.busy || activeTransfers > 0) {
      notify("Wait for active copies to finish before disconnecting.");
      return;
    }
    await call("disconnect", { connectionId: connection.id });
    setConnections((old) => old.filter((c) => c.id !== connection.id));
    for (const setter of [setLeft, setRight])
      setter((old) =>
        old.kind === "remote" && old.connectionId === connection.id
          ? { kind: "empty" }
          : old,
      );
    notify("Disconnected. Session credentials cleared.");
  }
  function toggleFavorite(id: string) {
    setFavorites((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
    );
  }
  const canExport = connections.some((c) => c.buckets.length > 0);
  function openImport() {
    setOpenedWorkspace(undefined);
    setWorkspaceOpen(true);
  }
  return (
    <div
      className={`app-shell dock-dual ${sidebarOpen ? "" : "sidebar-closed"}`}
    >
      <header className="app-header">
        <div className="brand">
          <BrandLogo />
        </div>
        {!sidebarOpen && (
          <button
            className="icon-button"
            aria-label="Show connections"
            onClick={() => setSidebarOpen(true)}
          >
            <PanelLeftOpen size={18} />
          </button>
        )}
        <div className="header-actions">
          <ThemePicker compact />
          <span
            className={`mode-label ${connections.length ? "" : "disconnected"}`}
          >
            <span />
            {connections.length ? "Live connection" : "No storage connected"}
          </span>
          <button className="button" onClick={openImport}>
            <FileCode2 size={16} />
            Import workspace
          </button>
          <button
            className="button"
            disabled={!canExport}
            title={
              canExport
                ? "Save connections and buckets as a .3am file"
                : "Connect storage with at least one bucket to export"
            }
            onClick={() => setExportOpen(true)}
          >
            <Download size={16} />
            Export workspace
          </button>
          <button className="button primary" onClick={() => openConnection()}>
            <Plus size={16} />
            Connect storage
          </button>
          <button
            className="icon-button"
            aria-label="Settings and shortcuts"
            onClick={() => setSettings(true)}
          >
            <Settings2 size={19} />
          </button>
        </div>
      </header>
      <div className="app-body">
        <aside className="sidebar" aria-label="Storage connections">
          <div className="workspace-label">
            <span className="workspace-symbol">
              <Layers3 size={16} />
            </span>
            <span>
              {workspaceName}
              <small>Local files. Every bucket.</small>
            </span>
            <button
              className="icon-button small sidebar-collapse"
              title="Hide connections"
              aria-label="Hide connections"
              onClick={() => setSidebarOpen(false)}
            >
              <PanelLeftClose size={16} />
            </button>
          </div>
          <div className="section-heading">
            CONNECTIONS{" "}
            <button
              className="icon-button small"
              aria-label="Add connection"
              onClick={() => openConnection()}
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="connections">
            {connections.length === 0 && (
              <div className="sidebar-empty">
                <HardDrive size={19} />
                <span>No connections yet</span>
                <small>Add your first storage provider.</small>
              </div>
            )}
            {connections.map((c) => (
              <div
                className={`connection-group ${connection?.id === c.id ? "current" : ""}`}
                key={c.id}
              >
                <button
                  className="connection-button"
                  onClick={() =>
                    c.buckets[0]
                      ? openBucket(c, c.buckets[0])
                      : notify("No accessible buckets on this connection.")
                  }
                >
                  <span className="provider-tile">
                    <ProviderIcon provider={c.provider} />
                  </span>
                  <span>
                    <b>{c.name}</b>
                    <small>{c.provider}</small>
                  </span>
                  <span className="connection-dot" title="Connected" />
                </button>
                {connection?.id === c.id && (
                  <div className="bucket-list">
                    {c.buckets.map((b) => (
                      <button
                        className={
                          tab?.connectionId === c.id && tab?.bucket === b
                            ? "active"
                            : ""
                        }
                        key={b}
                        onClick={() => openBucket(c, b)}
                      >
                        <HardDrive size={15} />
                        <span>{b}</span>
                        {tab?.connectionId === c.id && tab?.bucket === b && (
                          <span className="bucket-indicator" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button className="add-connection" onClick={() => openConnection()}>
            <Plus size={16} /> Add connection
          </button>
          <div className="sidebar-rule" />
          <div className="section-heading">
            FAVORITES <Star size={13} />
          </div>
          <div className="favorite-list">
            {favorites.length === 0 ? (
              <p className="sidebar-hint">Star a bucket to keep it close.</p>
            ) : (
              favorites.map((id) => {
                const split = id.indexOf(":");
                const c = connections.find((c) => c.id === id.slice(0, split));
                const b = id.slice(split + 1);
                return c ? (
                  <button key={id} onClick={() => openBucket(c, b)}>
                    <Star size={15} fill="currentColor" />
                    <span>{b}</span>
                  </button>
                ) : null;
              })
            )}
          </div>
          <div className="sidebar-rule" />
          <div className="section-heading">SUPPORTED PROVIDERS</div>
          <div className="provider-list">
            {providers.map((p) => (
              <button key={p} onClick={() => openConnection(p)}>
                <ProviderIcon provider={p} size={17} />
                <span>{p}</span>
                <Plus size={13} />
              </button>
            ))}
          </div>
          <div className="sidebar-bottom">
            <div className="privacy-icon">
              <ShieldCheck size={20} />
            </div>
            <strong>Your storage stays yours.</strong>
            <p>
              Direct connections. Session-only keys.
              <br />
              No middleman in the cloud.
            </p>
            <button onClick={() => setSettings(true)}>
              About 3am_S3Dock <ChevronRight size={13} />
            </button>
          </div>
        </aside>
        <main className="dual-workspace">
          <div
            className="explorer-pair"
            style={{ "--left-share": `${leftPercent}%` } as React.CSSProperties}
          >
            <ExplorerPane
              id="left"
              label="Left"
              location={left}
              other={right}
              connections={connections}
              active={activePane === "left"}
              onActivate={() => setActivePane("left")}
              onLocation={setLeft}
              onOtherLocation={setRight}
              onConnect={() => openConnection(undefined, "form", "left")}
              onImport={openImport}
              notify={notify}
              favorites={favorites}
              onFavorite={toggleFavorite}
            />
            <div
              className="pane-divider"
              role="separator"
              aria-label="Resize file panes"
              aria-orientation="vertical"
              aria-valuenow={leftPercent}
              aria-valuemin={35}
              aria-valuemax={65}
              tabIndex={0}
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  const box =
                    e.currentTarget.parentElement!.getBoundingClientRect();
                  setLeftPercent(
                    Math.max(
                      35,
                      Math.min(65, ((e.clientX - box.left) / box.width) * 100),
                    ),
                  );
                }
              }}
              onPointerUp={(e) =>
                e.currentTarget.releasePointerCapture(e.pointerId)
              }
              onDoubleClick={() => setLeftPercent(50)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  setLeftPercent((v) =>
                    Math.max(
                      35,
                      Math.min(65, v + (e.key === "ArrowRight" ? 2 : -2)),
                    ),
                  );
                }
              }}
            />
            <ExplorerPane
              id="right"
              label="Right"
              location={right}
              other={left}
              connections={connections}
              active={activePane === "right"}
              onActivate={() => setActivePane("right")}
              onLocation={setRight}
              onOtherLocation={setLeft}
              onConnect={() => openConnection(undefined, "form", "right")}
              onImport={openImport}
              notify={notify}
              favorites={favorites}
              onFavorite={toggleFavorite}
            />
          </div>
          <TransferShelf onActiveChange={setActiveTransfers} />
        </main>
      </div>
      <footer className="statusbar">
        <div>
          <span
            className={`status-dot ${connections.length ? "" : "disconnected"}`}
          />
          <strong>
            {connections.length ? "Connected" : "No storage connected"}
          </strong>
          <span className="status-separator" />
          <span>Sidebar opens in the {activePane} pane</span>
        </div>
        <div>
          <ShieldCheck size={13} />
          Credentials stay on your device
          <span className="status-separator" />
          <span>v0.9.0</span>
        </div>
      </footer>
      {workspaceOpen && (
        <WorkspaceImport
          key={
            openedWorkspace?.content
              ? openedWorkspace.name + openedWorkspace.content.length
              : "workspace"
          }
          initialFile={openedWorkspace}
          initialUrl={bootstrapUrl}
          onClose={() => {
            setWorkspaceOpen(false);
            setOpenedWorkspace(undefined);
          }}
          onConnections={importedWorkspace}
        />
      )}
      {connectOpen && (
        <ConnectionDialog
          initial={connectProvider}
          initialMode={connectMode}
          onClose={() => setConnectOpen(false)}
          onConnect={connected}
        />
      )}
      {exportOpen && (
        <WorkspaceExport
          connections={connections}
          name={workspaceName}
          onClose={() => setExportOpen(false)}
          onSaved={(path) => notify(`Workspace exported to ${path}`)}
        />
      )}
      {settings && (
        <div className="modal-backdrop">
          <section
            className="small-modal settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <div className="modal-title">
              <div>
                <BrandLogo />
                <h2 id="settings-title" className="sr-only">
                  3am_S3Dock settings
                </h2>
              </div>
              <button
                className="icon-button"
                onClick={closeSettings}
                disabled={updates.installing}
                aria-label="Close settings"
              >
                <X size={20} />
              </button>
            </div>
            <p>A native workspace for S3-compatible object storage.</p>
            <div className="settings-row">
              <div>
                <strong>Appearance</strong>
                <p>Follow your system or choose a theme.</p>
                <ThemePicker />
              </div>
            </div>
            {native && (
              <div className="settings-row">
                <Download size={19} />
                <div>
                  <strong>Software updates</strong>
                  <label className="update-option">
                    <input
                      type="checkbox"
                      checked={updates.automatic}
                      onChange={(e) => updates.toggle(e.target.checked)}
                    />
                    Check GitHub for updates at startup
                  </label>
                  <p role="status">{updates.status}</p>
                  {updates.available ? (
                    <>
                      <p>
                        Finish transfers first. Installing may restart S3Dock
                        and close connections.
                      </p>
                      <button
                        className="button"
                        disabled={
                          updates.installing ||
                          transfer.busy ||
                          activeTransfers > 0
                        }
                        onClick={() => void updates.install()}
                      >
                        Install v{updates.available.version}
                      </button>
                    </>
                  ) : (
                    <button
                      className="button"
                      disabled={updates.checking || updates.installing}
                      onClick={() => void updates.checkNow()}
                    >
                      Check for updates
                    </button>
                  )}
                </div>
              </div>
            )}
            <FileColorSettings />
            <div className="settings-row">
              <Download size={19} />
              <div>
                <strong>Workspace export</strong>
                <p>Save your connected providers and buckets to a .3am file.</p>
                <button
                  className="button"
                  disabled={!canExport || updates.installing}
                  onClick={() => {
                    setSettings(false);
                    setExportOpen(true);
                  }}
                >
                  Export workspace
                </button>
              </div>
            </div>
            <div className="settings-row">
              <ShieldCheck size={19} />
              <div>
                <strong>Private by design</strong>
                <p>
                  Keys are held in memory unless you explicitly include them in
                  an exported workspace. Reconnect after restarting the app.
                  Storage requests go directly from this app to your provider.
                </p>
              </div>
            </div>
            <div className="settings-row">
              <Keyboard size={19} />
              <div>
                <strong>Keyboard shortcuts</strong>
                <p>
                  ⌘ / Ctrl K — Search this folder
                  <br />⌘ / Ctrl click — Select multiple objects
                  <br />
                  F2 — Rename a file or folder
                  <br />
                  Escape — Close a dialog
                </p>
              </div>
            </div>
            <div className="settings-row">
              <Cloud size={19} />
              <div>
                <strong>Provider compatibility</strong>
                <p>
                  AWS S3, R2, MinIO, B2, Spaces, and custom S3 endpoints.
                  Features depend on provider support and your credentials’
                  permissions.
                </p>
              </div>
            </div>
            <div className="settings-row">
              <Info size={19} />
              <div>
                <strong>
                  Version 0.9.0 · {native ? "Tauri desktop" : "Browser preview"}
                </strong>
                <p>
                  Connections and credentials are session-only. Azure Blob and
                  native Google Cloud APIs are not included.
                </p>
              </div>
            </div>
            {connection && (
              <button
                className="button"
                disabled={updates.installing}
                onClick={() => {
                  setSettings(false);
                  void disconnectCurrent().catch((e) => notify(String(e)));
                }}
              >
                <LogOut size={15} />
                Disconnect {connection.name}
              </button>
            )}
          </section>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          <span>{toast}</span>
          <button
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
