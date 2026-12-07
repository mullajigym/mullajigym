import { z } from "zod";
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    v =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v + "T12:00:00Z").toISOString().startsWith(v),
    "Use a real calendar date"
  );
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const title = z.string().trim().min(1).max(120);
const note = z.string().max(1500).default("");
const status = z
  .enum([
    "PLANNED",
    "PENDING",
    "IN_PROGRESS",
    "COMPLETED",
    "SNOOZED",
    "SKIPPED",
    "CANCELLED",
  ])
  .default("PENDING");
const base = { title, date, status, notes: note };
const schema: Record<string, z.ZodType> = {
  workout: z.object({
    ...base,
    kind: z.literal("WORKOUT").default("WORKOUT"),
    sets: z
      .array(
        z.object({
          exerciseId: z.string().max(100),
          name: title.max(100),
          reps: z.number().int().min(0).max(500),
          weight: z.number().min(0).max(500),
          completed: z.boolean().default(false),
        })
      )
      .max(100)
      .default([]),
    rounds: z.number().int().min(1).max(30).default(3),
    roundSeconds: z.number().int().min(30).max(600).default(120),
    restSeconds: z.number().int().min(10).max(600).default(60),
    elapsedSeconds: z.number().int().min(0).max(86400).default(0),
  }),
  water: z.object({
    date,
    amountMl: z.number().int().min(10).max(2000),
    notes: note,
  }),
  food: z.object({
    date,
    title,
    slot: z
      .enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"])
      .default("BREAKFAST"),
    kcal: z.number().min(0).max(5000),
    protein: z.number().min(0).max(300),
    carbs: z.number().min(0).max(1000),
    fat: z.number().min(0).max(500),
    recipeId: z.string().max(100).optional(),
    notes: note,
  }),
  weight: z.object({
    date,
    kg: z.number().positive().max(500),
    heightCm: z.number().min(120).max(230).optional(),
    notes: note,
  }),
};
export const types = Object.keys(schema);
export function validateItem(type: string, data: unknown): Record<string, any> {
  if (!schema[type]) throw new Error("Unknown collection");
  return schema[type].parse(data) as Record<string, any>;
}
export const profileSchema = z.object({
  displayName: title,
  timezone: z.string().refine(v => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, "Use a supported timezone"),
  diet: z.enum(["UNSET", "VEG", "EGG", "NON_VEG", "VEGAN"]).default("UNSET"),
  excluded: z.array(z.string().max(60)).max(50).default([]),
  waterTarget: z.number().int().min(250).max(6000).default(2500),
  mori: z.boolean().default(true),
  reducedMotion: z.boolean().default(false),
  quietEnabled: z.boolean().default(true),
  quietStart: time.default("22:00"),
  quietEnd: time.default("07:00"),
  intensity: z.enum(["GENTLE", "BALANCED", "OFF"]).default("BALANCED"),
  favorites: z.array(z.string().max(100)).max(100).default([]),
});
