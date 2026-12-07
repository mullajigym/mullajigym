import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import type { TRPCError, TRPCDefaultErrorShape } from "@trpc/server";

export const SERVICE_UNAVAILABLE_MESSAGE =
  "The gym service is temporarily unavailable. Please try again or contact the administrator.";

const connectionCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "PROTOCOL_CONNECTION_LOST",
  "57P01",
  "57P02",
  "57P03",
]);
const tlsCodes = new Set([
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** Only allowlisted metadata is logged. Never copy messages, SQL or parameters. */
export function failureDiagnostic(error: unknown) {
  const seen = new Set<unknown>();
  let candidate: unknown = error;
  let code: string | undefined;
  for (let i = 0; candidate && i < 10 && !seen.has(candidate); i++) {
    seen.add(candidate);
    if (typeof candidate !== "object") break;
    const item = candidate as { code?: unknown; cause?: unknown };
    if (
      typeof item.code === "string" &&
      (/^[0-9A-Z]{5}$/.test(item.code) ||
        connectionCodes.has(item.code) ||
        tlsCodes.has(item.code) ||
        [
          "ER_NO_SUCH_TABLE",
          "ER_BAD_FIELD_ERROR",
          "ER_TABLEACCESS_DENIED_ERROR",
          "ER_ACCESS_DENIED_ERROR",
        ].includes(item.code))
    )
      code = item.code;
    candidate = item.cause;
  }
  if (
    code === "42P01" ||
    code === "42703" ||
    code === "ER_NO_SUCH_TABLE" ||
    code === "ER_BAD_FIELD_ERROR"
  )
    return {
      category: "database_schema",
      code,
      hint: "Check the intended database and apply its versioned schema migrations.",
    };
  if (code === "42501" || code === "ER_TABLEACCESS_DENIED_ERROR")
    return {
      category: "database_permissions",
      code,
      hint: "Check the application database role's privileges.",
    };
  if (code === "28P01" || code === "28000" || code === "ER_ACCESS_DENIED_ERROR")
    return {
      category: "database_authentication",
      code,
      hint: "Check the private database connection configuration.",
    };
  if (code === "3D000")
    return {
      category: "database_configuration",
      code,
      hint: "Check that the configured database exists on the intended endpoint.",
    };
  if (code && tlsCodes.has(code))
    return {
      category: "database_tls",
      code,
      hint: "Check the database TLS configuration and certificate trust.",
    };
  if (code && (connectionCodes.has(code) || code.startsWith("08")))
    return {
      category: "database_connection",
      code,
      hint: "Check database endpoint reachability and availability.",
    };
  return {
    category: "internal",
    code: code || "UNKNOWN",
    hint: "Use the error reference to investigate the server operation.",
  };
}

export const attachRequestId: RequestHandler = (_req, res, next) => {
  res.locals.requestId = randomUUID();
  res.setHeader("X-Request-ID", res.locals.requestId);
  next();
};

export function publicErrorShape(
  shape: TRPCDefaultErrorShape,
  error: TRPCError,
  requestId?: string
) {
  const { stack: _stack, ...data } = shape.data;
  return {
    ...shape,
    message:
      error.code === "INTERNAL_SERVER_ERROR"
        ? SERVICE_UNAVAILABLE_MESSAGE
        : shape.message,
    data: {
      ...data,
      ...(["INTERNAL_SERVER_ERROR", "UNAUTHORIZED", "FORBIDDEN"].includes(
        error.code
      ) && requestId
        ? { errorId: requestId }
        : {}),
    },
  };
}

export function logServerFailure(
  error: unknown,
  operation: string,
  requestId?: string
) {
  console.error(
    "[GymFlow]",
    JSON.stringify({
      event: "server_failure",
      operation,
      ...(requestId ? { errorId: requestId } : {}),
      ...failureDiagnostic(error),
    })
  );
}
