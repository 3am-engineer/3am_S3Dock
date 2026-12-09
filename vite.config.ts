import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const value = loadEnv(mode, process.cwd(), "VITE_DOCK_").VITE_DOCK_CONFIG_URL;
  if (value) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error("VITE_DOCK_CONFIG_URL must be a valid HTTPS URL.");
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        "Use a public HTTPS configuration endpoint without embedded credentials or query parameters. Supply API tokens at runtime.",
      );
    }
  }
  return {
    plugins: [react()],
    clearScreen: false,
    server: { watch: { ignored: ["**/src-tauri/**"] } },
  };
});
