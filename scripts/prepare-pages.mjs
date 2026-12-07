import { copyFile, writeFile } from "node:fs/promises";
await copyFile("hosting/cloudflare-worker.mjs", "dist/public/_worker.js");
await writeFile(
  "dist/public/_routes.json",
  JSON.stringify({
    version: 1,
    include: ["/*"],
    exclude: ["/assets/*", "/club-records/assets/*", "/gymflow-mark.svg"],
  })
);
await writeFile(
  "dist/public/_headers",
  "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n/club-records/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n"
);
console.log(
  "Prepared Cloudflare Pages output at dist/public (set API_ORIGIN in Pages)."
);
