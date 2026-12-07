import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root,
  plugins: [react()],
  build: { outDir: resolve(root, "../dist/public"), emptyOutDir: false },
});
