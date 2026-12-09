import { invoke, isTauri } from "@tauri-apps/api/core";
export const native = isTauri();
export async function call<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (!native)
    throw new Error(
      "Open the desktop app to connect to storage. Live storage and local file access require Tauri.",
    );
  return invoke<T>(command, args);
}
export async function copyText(text: string) {
  if (native) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
  } else await navigator.clipboard.writeText(text);
}
