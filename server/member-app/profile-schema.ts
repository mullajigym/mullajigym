import { z } from "zod";
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const memberSchema = z
  .object({
    goal: z.enum(["BULK", "LEAN", "FIT"]),
    frequency: z.number().int().min(1).max(2),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(6),
    age: z.number().int().min(18).max(100),
    sex: z.enum(["MALE", "FEMALE", "UNSPECIFIED"]),
    activity: z
      .enum(["SEDENTARY", "LIGHT", "MODERATE", "ACTIVE"])
      .default("LIGHT"),
    initialKg: z.number().min(30).max(300),
    initialCm: z.number().min(120).max(230),
    goalKg: z.number().min(30).max(300).nullable().default(null),
    goalBaselineKg: z.number().min(30).max(300).optional(),
    goalStartedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    proteinGrams: z.number().min(30).max(300).nullable().default(null),
    calories: z.number().int().min(1200).max(6000).nullable().default(null),
    waterMl: z.number().int().min(1000).max(6000).nullable().default(null),
    reminders: z.boolean().default(false),
    waterEveryMinutes: z.number().int().min(60).max(240).default(120),
    reminderStart: clock.default("08:00"),
    reminderEnd: clock.default("21:00"),
    trainingTime: clock.default("18:00"),
    proteinReminderTimes: z
      .array(clock)
      .min(1)
      .max(5)
      .default(["09:00", "13:00", "19:00"]),
    waterPortionMl: z.number().int().min(100).max(750).default(250),
    measurementTime: clock.default("09:00"),
    reminderSetupDone: z.boolean().default(false),
    tipsDismissed: z.boolean().default(false),
    trainingPlan: z.enum(["FULL1", "FULL2", "SPLIT3", "SPLIT6"]).optional(),
    leaderboardOptIn: z.boolean().default(false),
    bodyBadgeOptIn: z.boolean().default(false),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (
      !m.trainingPlan &&
      (new Set(m.days).size !== m.frequency || m.days.length !== m.frequency)
    )
      ctx.addIssue({
        code: "custom",
        message: "Choose a different training day for each weekly session.",
      });
    if (
      !m.trainingPlan &&
      m.frequency === 2 &&
      [1, 6].includes(Math.abs(m.days[0] - m.days[1]))
    )
      ctx.addIssue({
        code: "custom",
        message: "Leave at least one recovery day between full-body sessions.",
      });
    if (m.reminderStart >= m.reminderEnd)
      ctx.addIssue({
        code: "custom",
        message: "Reminder end must follow start.",
      });
  });
