import { build } from "vite";
import { resolve } from "node:path";
import { copyFile } from "node:fs/promises";
await build({
  configFile: "vite.config.ts",
  base: "/club-records/",
  build: { outDir: resolve("dist/public/club-records"), emptyOutDir: true },
});
await build({ configFile: "member-client/vite.config.ts" });
await copyFile(
  "client/public/gymflow-mark.svg",
  "dist/public/gymflow-mark.svg"
);
await import("./prepare-pages.mjs");
