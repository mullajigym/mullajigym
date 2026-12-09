import { TRPCError } from "@trpc/server";
import { publicProcedure } from "../_core/trpc";
import { readSession } from "./auth";
import { allowedMutationOrigin } from "../_core/hosting";
import { runAutomaticCheckouts } from "./automatic-checkout";

export const writeGuard = publicProcedure.use(({ ctx, type, next }) => {
  if (type === "mutation" && !allowedMutationOrigin(ctx.req))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Request origin is not allowed.",
    });
  return next();
});
export const authenticated = writeGuard.use(async ({ ctx, next }) => {
  const account = ctx.memberAccount || (await readSession(ctx.req));
  if (!account)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Please sign in to Evolix GymFlow.",
    });
  await runAutomaticCheckouts();
  return next({ ctx: { ...ctx, account } });
});
export const administrator = authenticated.use(({ ctx, next }) => {
  if (ctx.account.role !== "admin")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Administrator access is required.",
    });
  return next();
});
export const desk = authenticated.use(({ ctx, next }) => {
  if (ctx.account.role === "member")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Front-desk access is required.",
    });
  return next();
});
export function privateMember(
  account: { role: string; memberId: number | null },
  requested?: number
) {
  if (account.role === "frontdesk")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Personal fitness and fee records are private.",
    });
  if (account.role === "member") {
    if (
      !account.memberId ||
      (requested !== undefined && requested !== account.memberId)
    )
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You can only access your own personal records.",
      });
    return account.memberId;
  }
  if (!requested)
    throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a member." });
  return requested;
}
