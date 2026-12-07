// Creates fictional fixtures only on the existing loopback PostgreSQL QA server.
// It never reads .env or connects to the existing gym/MySQL or a cloud database.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { build } from "esbuild";
import { postgresAliases } from "../scripts/build-server.mjs";

const suffix = randomBytes(6).toString("hex");
const name = `gymflow_fresh_test_${suffix}`;
const owner = `gymflow_fresh_app_${suffix}`;
const reader = `gymflow_fresh_read_${suffix}`;
const password = randomBytes(24).toString("hex");
const readerPassword = randomBytes(24).toString("hex");
const directory = path.resolve(".local/fresh-compatibility", suffix);
await mkdir(directory, { recursive: true });
const targetPath = path.join(directory, "target.json");
const target = {
  name,
  port: 5544,
  marker: `FICTIONAL FRESH SETUP ${suffix}`,
  databaseUrl: `postgresql://${owner}:${password}@127.0.0.1:5544/${name}`,
  readerRole: reader,
  readerDatabaseUrl: `postgresql://${reader}:${readerPassword}@127.0.0.1:5544/${name}`,
  adminLogin: `fictional owner ${suffix}`,
  adminPassword: `Fictional!${randomBytes(16).toString("hex")}`,
  deskLogin: `fictional-desk-${suffix}@example.invalid`,
  deskPassword: `Fictional!${randomBytes(16).toString("hex")}`,
  memberLogin: `fictional member ${suffix}`,
  memberPassword: `Fictional!${randomBytes(16).toString("hex")}`,
  directory,
};
const root = new Pool({
  host: "127.0.0.1",
  port: 5544,
  database: "postgres",
  user: "mullaji_qa",

  max: 1,
});
try {
  const {
    rows: [identity],
  } = await root.query(
    "SELECT current_database() db,host(inet_server_addr()) address,inet_server_port() port"
  );
  if (
    identity.db !== "postgres" ||
    identity.address !== "127.0.0.1" ||
    identity.port !== 5544
  )
    throw Error("Refused unexpected PostgreSQL QA control target.");
  // All identifiers/passwords here are generated hex with fixed prefixes.
  await root.query(`CREATE ROLE ${owner} LOGIN PASSWORD '${password}'`);
  await root.query(`CREATE ROLE ${reader} LOGIN PASSWORD '${readerPassword}'`);
  await root.query(`CREATE DATABASE ${name} OWNER ${owner}`);
} finally {
  await root.end();
}
await writeFile(targetPath, JSON.stringify(target, null, 2));
await writeFile(
  ".local/fresh-compatibility/target.json",
  JSON.stringify(target, null, 2)
);
console.log(
  `Asserted loopback QA target; created isolated fictional database ${name}.`
);

const output = path.join(directory, "verify.mjs");
await build({
  entryPoints: ["hosting/verify-fresh-postgres.ts"],
  bundle: true,
  platform: "node",
  packages: "external",
  format: "esm",
  outfile: output,
  plugins: [
    postgresAliases,
    {
      name: "loopback-qa-port",
      setup(builder) {
        builder.onLoad(
          { filter: /verify-fresh-postgres\.ts$/ },
          async args => ({
            contents: (await readFile(args.path, "utf8")).replaceAll(
              "5439",
              "5544"
            ),
            loader: "ts",
          })
        );
      },
    },
  ],
});
const emptyEnvironment = path.join(directory, "empty.env");
await writeFile(
  emptyEnvironment,
  "# Isolated QA: no real local environment is loaded.\n"
);
const environment = {
  ...process.env,
  DOTENV_CONFIG_PATH: emptyEnvironment,
  DATABASE_URL: target.databaseUrl,
  MIGRATION_DATABASE_URL: target.databaseUrl,
  FRESH_TEST_TARGET_PATH: targetPath,
  ADMIN_LOGIN: target.adminLogin,
  ADMIN_PASSWORD: target.adminPassword,
  FRONTDESK_LOGIN: target.deskLogin,
  FRONTDESK_PASSWORD: target.deskPassword,
  GYM_NAME: target.marker,
  NODE_ENV: "production",
  MEMBER_APP_ENABLED: "0",
  GYMFLOW_LOCAL_PREVIEW: "0",
};
async function run(args, shouldFail = false) {
  const result = spawnSync(process.execPath, args, {
    env: environment,
    encoding: "utf8",
  });
  if (shouldFail) {
    if (result.status === 0 || !result.stderr.includes("Target is not empty"))
      throw Error(
        "The repeated bootstrap did not refuse the nonempty test target as expected."
      );
    console.log(
      "PASS Existing setup refused a second bootstrap without overwriting accounts/settings."
    );
  } else {
    if (result.status !== 0) {
      // Keep detailed test-only diagnostics local, and do not expose credentials.
      await writeFile(
        path.join(directory, "failure.log"),
        `${result.stdout}\n${result.stderr}`
      );
      throw Error(
        `Fresh verification step failed (${args.at(-1)}); inspect ignored local failure.log.`
      );
    }
    process.stdout.write(result.stdout);
  }
}
await run([output, "empty"]);
const migrate = [
  "--import",
  "tsx",
  "scripts/migrate-postgres.ts",
  `--confirm-target=${name}`,
];
await run(migrate);
await run([output, "migrated"]);
await run(migrate);
await run([output, "migrated-again"]);
const bootstrap = [
  "--import",
  "tsx",
  "scripts/bootstrap-postgres.ts",
  `--confirm-empty-target=${name}`,
];
await run(bootstrap);
await run([output, "bootstrapped"]);
await run(bootstrap, true);
await run([output, "complete"]);
console.log(
  "Fresh PostgreSQL setup verification finished. Fictional credentials remain only in ignored local manifests."
);
