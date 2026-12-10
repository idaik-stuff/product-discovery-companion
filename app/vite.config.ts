import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export const SERVER_PORT = 4317;

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    proxy: { "/api": `http://127.0.0.1:${SERVER_PORT}` },
  },
  test: {
    root: ".",
    include: ["tests/**/*.test.{ts,tsx}"],
    environment: "node",
    // Screen tests build a whole product over HTTP before they render; the 5 s default is too
    // tight when the whole suite runs at once (they pass on their own).
    testTimeout: 15_000,
  },
});
