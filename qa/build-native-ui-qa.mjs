// Fictional localhost QA only. Never package these simulated SDK bundles in an APK.
import { build } from "vite";
import { resolve } from "node:path";
const bridge = resolve("qa/native-ui-bridge.mjs");
await build({
  configFile: "member-client/vite.config.ts",
  base: "/qa-native/",
  build: { outDir: resolve("dist/public/qa-native"), emptyOutDir: true },
  resolve: {
    alias: Object.fromEntries(
      [
        "@capacitor/core",
        "@capacitor/app",
        "@capacitor/local-notifications",
        "@capgo/capacitor-native-biometric",
      ].map(name => [name, bridge])
    ),
  },
  define: {
    "import.meta.env.VITE_API_ORIGIN": JSON.stringify(
      "https://mullajigym.pages.dev"
    ),
    "import.meta.env.VITE_APP_ORIGIN": JSON.stringify(
      "https://mullajigym.pages.dev"
    ),
  },
});

await build({
  configFile: "vite.config.ts",
  base: "/club-records/",
  build: { outDir: resolve("dist/public/club-records"), emptyOutDir: true },
  resolve: {
    alias: Object.fromEntries(
      [
        "@capacitor/core",
        "@capacitor/app",
        "@capacitor/local-notifications",
        "@capgo/capacitor-native-biometric",
      ].map(name => [name, bridge])
    ),
  },
  define: {
    "import.meta.env.VITE_API_ORIGIN": JSON.stringify(
      "https://mullajigym.pages.dev"
    ),
    "import.meta.env.VITE_APP_ORIGIN": JSON.stringify(
      "https://mullajigym.pages.dev"
    ),
  },
});
