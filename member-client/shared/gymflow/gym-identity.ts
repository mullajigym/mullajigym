// Selected pure GymFlow helpers; no live services or account data.
export function istDay(value: Date | string = new Date()) {
  const date = new Date(value);
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export const exerciseIdentity = (exercise: string) =>
  exercise.trim().toLowerCase().replace(/\s+/g, " ");
export function personalRecords(
  logs: {
    exercise: string;
    weightKg: string;
    reps: number;
    performedOn: string;
  }[]
) {
  const groups = new Map<
    string,
    { exercise: string; weightKg: number; reps: number; performedOn: string }
  >();
  for (const log of logs) {
    const key = exerciseIdentity(log.exercise);
    const old = groups.get(key);
    const kg = Number(log.weightKg);
    if (
      !old ||
      kg > old.weightKg ||
      (kg === old.weightKg && log.reps > old.reps)
    )
      groups.set(key, {
        exercise: log.exercise,
        weightKg: kg,
        reps: log.reps,
        performedOn: log.performedOn,
      });
  }
  return [...groups.values()].sort((a, b) =>
    a.exercise.localeCompare(b.exercise)
  );
}