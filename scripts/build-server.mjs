import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const postgresAliases = {
  name: "gymflow-postgres-pair",
  setup(builder) {
    const replacements = new Map([
      [
        path.resolve("drizzle/schema"),
        path.resolve("drizzle/schema.postgres.ts"),
      ],
      [path.resolve("server/db"), path.resolve("server/postgres/db.ts")],
    ]);
    builder.onResolve({ filter: /^\./ }, args => {
      const key = path
        .resolve(args.resolveDir, args.path)
        .replace(/\.(ts|js)$/, "");
      const replacement = replacements.get(key);
      return replacement ? { path: replacement } : null;
    });
  },
};
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const postgres = process.argv.includes("--postgres");
  const outfile = postgres ? "dist/postgres/index.js" : "dist/index.js";
  await build({
    entryPoints: postgres
      ? {
          index: "server/_core/index.ts",
          "check-database": "scripts/check-postgres.ts",
        }
      : ["server/_core/index.ts"],
    bundle: true,
    platform: "node",
    packages: "external",
    format: "esm",
    ...(postgres ? { outdir: "dist/postgres" } : { outfile }),
    plugins: postgres ? [postgresAliases] : [],
  });
  console.log(
    `Built ${postgres ? "PostgreSQL hosting" : "MySQL local"} server: ${outfile}`
  );
}
