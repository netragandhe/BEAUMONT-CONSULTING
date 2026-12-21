import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

function resolveBackendTarget(mode) {
  const env = loadEnv(mode, process.cwd(), "");
  if (env.VITE_PROXY_TARGET) return env.VITE_PROXY_TARGET;
  // Auto-detect local backend PORT from ../backend/.env so both PORT=4000 and PORT=4100 setups work without conflicts.
  const backendEnvPath = path.resolve(process.cwd(), "../backend/.env");
  if (fs.existsSync(backendEnvPath)) {
    const match = fs.readFileSync(backendEnvPath, "utf8").match(/^PORT\s*=\s*(\d+)/m);
    if (match) return `http://127.0.0.1:${match[1]}`;
  }
  return "http://127.0.0.1:4000";
}

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: resolveBackendTarget(mode),
        changeOrigin: true,
      },
    },
  },
}));
