import { TRPCError } from "@trpc/server";
import { and, asc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import { gymWorkouts } from "../../drizzle/schema";
import { istDay, weekStart } from "../../shared/gym";
import {
  buildWorkoutProgress,
  validProgressDay,
} from "../../shared/workout-progress";
import { router } from "../_core/trpc";
import { database } from "./auth";
import { authenticated } from "./procedures";

const day = z
  .string()
  .refine(validProgressDay, "Choose a valid calendar date.");
const input = z.discriminatedUnion("view", [
  z.object({ view: z.literal("weekly"), week: day }).strict(),
  z
    .object({
      view: z.literal("monthly"),
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .refine(
          value => validProgressDay(`${value}-01`),
          "Choose a valid month."
        ),
    })
    .strict(),
]);

export const progressRouter = router({
  report: authenticated.input(input).query(async ({ ctx, input }) => {
    // This report has no caller-selected member ID, including for staff.
    if (ctx.account.role !== "member" || !ctx.account.memberId)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "My Progress is private to your member account.",
      });
    const today = istDay();
    if (
      input.view === "weekly"
        ? weekStart(input.week) > weekStart(today)
        : input.month > today.slice(0, 7)
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Choose the current period or a past period.",
      });
    const db = await database();
    const logs = await db
      .select({
        id: gymWorkouts.id,
        exercise: gymWorkouts.exercise,
        performedOn: gymWorkouts.performedOn,
        weightKg: gymWorkouts.weightKg,
        sets: gymWorkouts.sets,
        reps: gymWorkouts.reps,
      })
      .from(gymWorkouts)
      .where(
        and(
          eq(gymWorkouts.memberId, ctx.account.memberId),
          lte(gymWorkouts.performedOn, today)
        )
      )
      .orderBy(asc(gymWorkouts.performedOn), asc(gymWorkouts.id));
    return buildWorkoutProgress(logs, input, today);
  }),
});
