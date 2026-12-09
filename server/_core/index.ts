import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { networkInterfaces } from "node:os";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { appOrigin } from "./hosting";
import { getDb } from "../db";
import { createHealthHandler } from "./health";
import { attachRequestId, logServerFailure } from "./errorHandling";

import { memberAppRouter } from "../member-app/router";
import { prepareAutomaticCheckout } from "../gym/automatic-checkout";

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use(attachRequestId);
  appOrigin(); // Fail on an invalid configured public origin before accepting traffic.
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  if (process.env.MEMBER_APP_ENABLED === "1")
    app.use("/api/member-app", await memberAppRouter());
  await prepareAutomaticCheckout();
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", createHealthHandler(getDb));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/platform/config.js", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .type("application/javascript")
      .send(publicPlatformScript());
  });
  if (process.env.MANUS_OAUTH_API_URL) registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path, ctx }) {
        if (error.code === "INTERNAL_SERVER_ERROR")
          logServerFailure(error, path || "trpc_request", ctx?.requestId);
      },
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.API_ONLY === "1") {
    app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  } else if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  const host = process.env.HOST || "127.0.0.1";
  server.listen(port, host, () => {
    console.log(
      `Local: http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`
    );
    if (host === "0.0.0.0") {
      for (const addresses of Object.values(networkInterfaces())) {
        for (const address of addresses || []) {
          if (address.family === "IPv4" && !address.internal)
            console.log(`Network: http://${address.address}:${port}`);
        }
      }
    }
  });
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 10_000).unref();
    });
}

startServer().catch(error => {
  logServerFailure(error, "server_startup");
  process.exit(1);
});
