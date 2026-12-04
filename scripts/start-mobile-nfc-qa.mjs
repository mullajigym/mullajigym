import "dotenv/config";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!process.argv.includes("--isolated-fictional-data")) {
  throw Error(
    "Pass --isolated-fictional-data to start the isolated QA server."
  );
}
const url = new URL(process.env.DATABASE_URL || "");
url.pathname = "/gymflow_test";
if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw Error("The QA server requires the dedicated loopback test database.");
}
const build = new URL("../.local/mobile-nfc-build/index.js", import.meta.url);
if (!existsSync(fileURLToPath(build)))
  throw Error("Build the isolated QA output first.");
process.env.DATABASE_URL = url.toString();
process.env.HOST = "127.0.0.1";
process.env.PORT = "3001";
process.env.NODE_ENV = "production";
await import(build.href);
