import "dotenv/config";
import { getDb, closeDb } from "../server/postgres/db";
import { inspectDatabaseReadiness } from "../server/gym/schema-readiness";
import { failureDiagnostic } from "../server/_core/errorHandling";

/** Read-only diagnostic for the exact configured database, without SQL Editor. */
async function check() {
  let url: URL;
  try {
    url = new URL(
      process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || ""
    );
    const name = decodeURIComponent(url.pathname.slice(1));
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !name ||
      !process.argv.includes(`--confirm-target=${name}`)
    )
      throw Error();
  } catch {
    console.error(
      "Set a private PostgreSQL URL and pass --confirm-target=EXACT_DATABASE_NAME. No database changes were made."
    );
    process.exitCode = 2;
    return;
  }
  process.env.DATABASE_URL = url.toString();
  try {
    const result = await inspectDatabaseReadiness(await getDb());
    if (result.ready) console.log(JSON.stringify({ status: "ready" }));
    else {
      console.error(
        JSON.stringify({
          status: "not_ready",
          reason: result.reason,
          ...(result.error ? failureDiagnostic(result.error) : {}),
        })
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      JSON.stringify({ status: "not_ready", ...failureDiagnostic(error) })
    );
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
await check();
