import mysql from "mysql2/promise";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

if (existsSync(".env"))
  throw new Error(
    "A local environment already exists. Use the normal start command; bootstrap does not overwrite it."
  );
const rootPassword = randomBytes(24).toString("hex");
const appPassword = randomBytes(24).toString("hex");
const connection = await mysql.createConnection({
  host: "127.0.0.1",
  port: 3308,
  user: "root",
  password: "",
});
try {
  await connection.query("ALTER USER 'root'@'localhost' IDENTIFIED BY ?", [
    rootPassword,
  ]);
  for (const name of ["gymflow", "gymflow_test"]) {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  }
  await connection.query("CREATE USER 'gymflow'@'localhost' IDENTIFIED BY ?", [
    appPassword,
  ]);
  await connection.query(
    "GRANT ALL PRIVILEGES ON gymflow.* TO 'gymflow'@'localhost'"
  );
  await connection.query(
    "GRANT ALL PRIVILEGES ON gymflow_test.* TO 'gymflow'@'localhost'"
  );
  await writeFile(
    ".env",
    `DATABASE_URL=mysql://gymflow:${appPassword}@127.0.0.1:3308/gymflow\nGYMFLOW_LOCAL_PREVIEW=1\nHOST=127.0.0.1\nPORT=3000\nTZ=UTC\n`
  );
  await writeFile(
    ".local/root-credentials.json",
    JSON.stringify({ user: "root", password: rootPassword, port: 3308 })
  );
  console.log(
    "Created isolated local MySQL databases and ignored local configuration."
  );
} finally {
  await connection.end();
}
