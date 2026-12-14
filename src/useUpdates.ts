import { useCallback, useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { native } from "./api";

const preference = "s3dock-check-updates";

export function useUpdates(notify: (message: string) => void) {
  const [automatic, setAutomatic] = useState(
    () => localStorage.getItem(preference) === "true",
  );
  const [available, setAvailable] = useState<Update | null>(null);
  const [status, setStatus] = useState("");
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const started = useRef(false);

  useEffect(
    () => () => {
      if (available) void available.close().catch(() => {});
    },
    [available],
  );

  const checkNow = useCallback(
    async (background = false) => {
      setChecking(true);
      setStatus("Checking GitHub Releases…");
      try {
        const update = await check({ timeout: 15000 });
        setAvailable(update);
        if (update) {
          const message = `Version ${update.version} is available.`;
          setStatus(message);
          if (background) notify(message + " Open Settings to install.");
        } else setStatus("You’re up to date.");
      } catch {
        setStatus("Could not check for a compatible update. Try again later.");
      } finally {
        setChecking(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (started.current || !native) return;
    started.current = true;
    if (automatic) void checkNow(true);
  }, [automatic, checkNow]);

  async function install() {
    if (!available || installing) return;
    setInstalling(true);
    setStatus("Downloading and verifying the update…");
    try {
      await available.downloadAndInstall();
      setAvailable(null);
      setStatus("Update installed. Quit and reopen S3Dock to finish.");
    } catch {
      setStatus(
        "Update failed. Check your connection and installation permissions, then try again.",
      );
    } finally {
      setInstalling(false);
    }
  }

  function toggle(enabled: boolean) {
    localStorage.setItem(preference, String(enabled));
    setAutomatic(enabled);
  }
  return {
    automatic,
    toggle,
    available,
    status,
    checking,
    installing,
    checkNow,
    install,
  };
}
