import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { TRPCError } from "@trpc/server";
import { publicProcedure, router } from "./trpc";
import {
  attachRequestId,
  failureDiagnostic,
  logServerFailure,
  SERVICE_UNAVAILABLE_MESSAGE,
} from "./errorHandling";
import { createHealthHandler } from "./health";
import { inspectDatabaseReadiness } from "../gym/schema-readiness";

vi.mock("../gym/schema-readiness", () => ({
  inspectDatabaseReadiness: vi.fn(),
}));
const privateText =
  "Failed query: SELECT password_hash FROM gym_accounts params: PRIVATE-LOGIN,password-secret,postgresql://user:password@host/db";
const databaseError = Object.assign(new Error(privateText), {
  cause: Object.assign(new Error(privateText), { code: "42P01" }),
});
let server: Server, base: string;
beforeAll(async () => {
  const app = express();
  app.use(attachRequestId);
  app.use(express.json());
  app.get(
    "/api/health",
    createHealthHandler(async () => ({}))
  );
  const testRouter = router({
    fail: publicProcedure.query(() => {
      throw databaseError;
    }),
    reject: publicProcedure.query(() => {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "The login or password is incorrect.",
      });
    }),
  });
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: testRouter,
      createContext: ({ req, res }) => ({
        req,
        res,
        user: null,
        requestId: res.locals.requestId,
      }),
    })
  );
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

describe("Safe public errors and internal diagnostics", () => {
  it("redacts query, credentials and stack in a real tRPC HTTP failure, with a matching error reference", async () => {
    const response = await fetch(base + "/api/trpc/fail");
    const raw = await response.text();
    const body = JSON.parse(raw).error.json;
    expect(response.status).toBe(500);
    expect(body.message).toBe(SERVICE_UNAVAILABLE_MESSAGE);
    expect(body.data.errorId).toBe(response.headers.get("X-Request-ID"));
    expect(body.data.errorId).toMatch(/^[a-f0-9-]{36}$/);
    expect(body.data).not.toHaveProperty("stack");
    for (const value of [
      "SELECT",
      "PRIVATE-LOGIN",
      "password-secret",
      "postgresql:",
      "password_hash",
      "42P01",
    ])
      expect(raw).not.toContain(value);
  });
  it("preserves intended invalid-login messages while removing stack traces", async () => {
    const response = await fetch(base + "/api/trpc/reject");
    const body = (await response.json()).error.json;
    expect(response.status).toBe(401);
    expect(body.message).toBe("The login or password is incorrect.");
    expect(body.data.errorId).toBe(response.headers.get("X-Request-ID"));
    expect(body.data).not.toHaveProperty("stack");
  });
  it.each([
    ["42P01", "database_schema"],
    ["42703", "database_schema"],
    ["42501", "database_permissions"],
    ["28P01", "database_authentication"],
    ["3D000", "database_configuration"],
    ["ECONNREFUSED", "database_connection"],
    ["CERT_HAS_EXPIRED", "database_tls"],
    ["ER_NO_SUCH_TABLE", "database_schema"],
  ])(
    "classifies a nested %s cause without copying its message",
    (code, category) => {
      const value = failureDiagnostic(
        new Error(privateText, {
          cause: Object.assign(new Error(privateText), { code }),
        })
      );
      expect(value).toMatchObject({ code, category });
      expect(JSON.stringify(value)).not.toContain("PRIVATE-LOGIN");
    }
  );
  it("logs only reference, operation and allowlisted diagnostic metadata", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      logServerFailure(databaseError, "gym.login", "reference-123");
      const message = spy.mock.calls.flat().join(" ");
      expect(message).toContain("42P01");
      expect(message).toContain("reference-123");
      expect(message).toContain("gym.login");
      for (const value of [
        "SELECT",
        "PRIVATE-LOGIN",
        "password-secret",
        "postgresql:",
      ])
        expect(message).not.toContain(value);
    } finally {
      spy.mockRestore();
    }
  });
  it("handles unknown and cyclic causes without logging arbitrary codes or messages", () => {
    const cyclic: any = { code: "private-password-value" };
    cyclic.cause = cyclic;
    expect(failureDiagnostic(cyclic)).toMatchObject({
      code: "UNKNOWN",
      category: "internal",
    });
  });
});

describe("Public database readiness response", () => {
  it.each([
    "database_unconfigured",
    "schema_unavailable",
    "setup_required",
  ] as const)("returns503 for %s", async reason => {
    vi.mocked(inspectDatabaseReadiness).mockResolvedValueOnce({
      ready: false,
      reason,
    });
    const response = await fetch(base + "/api/health");
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toMatchObject({
      status: "unavailable",
      reason,
      errorId: response.headers.get("X-Request-ID"),
    });
  });
  it("does not serialize private cause metadata on schema failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.mocked(inspectDatabaseReadiness).mockResolvedValueOnce({
        ready: false,
        reason: "schema_unavailable",
        error: databaseError,
      });
      const response = await fetch(base + "/api/health");
      const raw = await response.text();
      expect(response.status).toBe(503);
      expect(raw).not.toContain("SELECT");
      expect(raw).not.toContain("PRIVATE-LOGIN");
      expect(raw).not.toContain("42P01");
      expect(spy.mock.calls.flat().join(" ")).toContain("42P01");
    } finally {
      spy.mockRestore();
    }
  });
  it("returns200 only when the full readiness probe succeeds", async () => {
    vi.mocked(inspectDatabaseReadiness).mockResolvedValueOnce({ ready: true });
    const response = await fetch(base + "/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
