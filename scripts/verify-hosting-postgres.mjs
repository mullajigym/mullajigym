import { build } from "esbuild";
import { postgresAliases } from "./build-server.mjs";
await build({
  entryPoints: ["hosting/verify-postgres.ts"],
  bundle: true,
  platform: "node",
  packages: "external",
  format: "esm",
  outfile: ".local/hosting-qa/regression.mjs",
  plugins: [postgresAliases],
});
await import("../.local/hosting-qa/regression.mjs");
