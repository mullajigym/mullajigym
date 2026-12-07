import { bmi } from "./member.ts";
import type { Data, Item } from "./domain.ts";
export function weightGoal(member: Data, items: Item[], asOf: string) {
  const measurements = items
    .filter(i => i.type === "weight" && i.data.date <= asOf)
    .sort(
      (a, b) =>
        b.data.date.localeCompare(a.data.date) ||
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
    );
  const current = Number(measurements[0]?.data.kg || member.initialKg),
    goal = Number(member.goalKg),
    start = Number(member.goalBaselineKg || member.initialKg);
  if (!goal) return null;
  const distance = Math.abs(goal - start),
    remaining = Math.abs(goal - current),
    percent =
      distance < 0.5
        ? remaining <= 0.5
          ? 100
          : 0
        : Math.round(
            Math.max(
              0,
              Math.min(100, ((distance - remaining) / distance) * 100)
            )
          );
  return {
    current,
    goal,
    start,
    remaining: Math.round(remaining * 10) / 10,
    percent,
    achieved: remaining <= 0.5,
    eligible:
      member.age >= 20 &&
      bmi(goal, member.initialCm) >= 18.5 &&
      bmi(goal, member.initialCm) <= 30,
  };
}
export function monthlyGoalProgress(
  member: Data,
  items: Item[],
  month: string
) {
  const rows = items
    .filter(i => i.type === "weight" && i.data.date.startsWith(month))
    .sort((a, b) => a.data.date.localeCompare(b.data.date));
  const goal = weightGoal(member, rows, month + "-31");
  if (
    !goal ||
    !goal.eligible ||
    rows.length < 2 ||
    Date.parse(rows.at(-1)!.data.date) - Date.parse(rows[0].data.date) <
      7 * 86400000
  )
    return { percent: null, label: "Building a baseline" };
  return {
    percent: goal.percent,
    label: goal.achieved
      ? "Personal goal reached"
      : `${goal.percent}% toward personal goal`,
  };
}
