import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSyncExternalStore } from "react";
import { Sun, Moon, Monitor } from "lucide-react";
type Theme = "light" | "dark" | "system";
const key = "3am-dock-appearance";
const media = window.matchMedia("(prefers-color-scheme: dark)");
let preference: Theme = "system";
try {
  const saved = localStorage.getItem(key);
  if (saved === "light" || saved === "dark") preference = saved;
} catch {
  /* Storage can be unavailable in restricted webviews. */
}
const subscribers = new Set<() => void>();
function apply() {
  document.documentElement.dataset.theme =
    preference === "system" ? (media.matches ? "dark" : "light") : preference;
  if (isTauri())
    void getCurrentWindow()
      .setTheme(preference === "system" ? null : preference)
      .catch(() => {});
  subscribers.forEach((notify) => notify());
}
media.addEventListener("change", apply);
window.addEventListener("storage", (e) => {
  if (e.key !== key) return;
  preference =
    e.newValue === "light" || e.newValue === "dark" ? e.newValue : "system";
  apply();
});
apply();
function choose(value: Theme) {
  preference = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep session preference. */
  }
  apply();
}
function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}
export default function ThemePicker({
  compact = false,
}: {
  compact?: boolean;
}) {
  const value = useSyncExternalStore(subscribe, () => preference);
  const Icon = value === "system" ? Monitor : value === "dark" ? Moon : Sun;
  if (compact)
    return (
      <label className="theme-select" title="Appearance">
        <Icon size={16} />
        <select
          aria-label="Appearance"
          value={value}
          onChange={(e) => choose(e.target.value as Theme)}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    );
  return (
    <div className="theme-options" role="group" aria-label="Appearance">
      {(["light", "dark", "system"] as const).map((theme) => {
        const Symbol =
          theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
        return (
          <button
            key={theme}
            className="button"
            aria-pressed={value === theme}
            onClick={() => choose(theme)}
          >
            <Symbol size={16} />
            {theme[0].toUpperCase() + theme.slice(1)}
          </button>
        );
      })}
    </div>
  );
}
