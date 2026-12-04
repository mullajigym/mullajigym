import { copyFile, writeFile } from "node:fs/promises";
await copyFile("hosting/cloudflare-worker.mjs", "dist/public/_worker.js");
await writeFile(
  "dist/public/_routes.json",
  JSON.stringify({
    version: 1,
    include: ["/*"],
    exclude: ["/assets/*", "/gymflow-mark.svg"],
  })
);
await writeFile(
  "dist/public/_headers",
  "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n"
);
console.log(
  "Prepared Cloudflare Pages output at dist/public (set API_ORIGIN in Pages)."
);
