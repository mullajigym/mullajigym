import { spawn } from "node:child_process";
const development = process.argv[2] !== "production";
const child = spawn(
  process.execPath,
  development
    ? ["--import", "tsx", "server/_core/index.ts"]
    : ["dist/index.js"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: development ? "development" : "production",
      TZ: "UTC",
    },
  }
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code || 0));
