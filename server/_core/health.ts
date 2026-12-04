import type { RequestHandler } from "express";
import { inspectDatabaseReadiness } from "../gym/schema-readiness";
import { logServerFailure } from "./errorHandling";

/** Readiness is read-only; it never initializes or repairs a database. */
export function createHealthHandler(
  getDatabase: () => Promise<any>
): RequestHandler {
  return async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const readiness = await inspectDatabaseReadiness(await getDatabase());
      if (readiness.ready) {
        res.json({ status: "ok" });
        return;
      }
      if (readiness.error)
        logServerFailure(
          readiness.error,
          "database_readiness",
          res.locals.requestId
        );
      res
        .status(503)
        .json({
          status: "unavailable",
          reason: readiness.reason,
          errorId: res.locals.requestId,
        });
    } catch (error) {
      logServerFailure(error, "database_readiness", res.locals.requestId);
      res
        .status(503)
        .json({
          status: "unavailable",
          reason: "schema_unavailable",
          errorId: res.locals.requestId,
        });
    }
  };
}
