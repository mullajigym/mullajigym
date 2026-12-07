import { build } from "vite";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

// The APK bundles its UI. Only API requests use the existing public HTTPS host.
const origin = "https://mullajigym.pages.dev";
process.env.VITE_API_ORIGIN = origin;
process.env.VITE_APP_ORIGIN = origin;
await build({
  configFile: "vite.config.ts",
  base: "/club-records/",
  build: { outDir: resolve("dist/native/club-records"), emptyOutDir: true },
});
await build({
  configFile: "member-client/vite.config.ts",
  build: { outDir: resolve("dist/native"), emptyOutDir: false },
});
await mkdir("dist/native", { recursive: true });
await writeFile(
  "dist/native/native-build.json",
  JSON.stringify(
    {
      appId: "com.mullajigym.member",
      version: "0.7.0-live",
      apiOrigin: origin,
      appOrigin: origin,
      commit: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
    },
    null,
    2
  )
);
console.log("Built bundled Mullaji Gym UI for the live HTTPS service.");
