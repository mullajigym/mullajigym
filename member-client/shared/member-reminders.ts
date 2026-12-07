import {
  addDays,
  localDay,
  quietDelivery,
  zonedInstant,
  weekday,
  type Data,
  type Item,
} from "./domain.ts";
import { memberSummary } from "./member.ts";
export function memberReminderPlan(
  member: Data,
  profile: Data,
  items: Item[],
  now = new Date()
) {
  const today = localDay(now, profile.timezone),
    summary = memberSummary(member, items, today);
  const plan: {
    id: number;
    title: string;
    body: string;
    at: string;
    kind: string;
  }[] = [];
  function add(day: string, time: string, kind: string, body: string) {
    const quiet = quietDelivery(day, time, profile);
    if (quiet.day !== day || quiet.time !== time) return;
    const at = zonedInstant(day, time, profile.timezone);
    if (Date.parse(at) <= +now) return;
    const label = (
      {
        WATER: "Water reminder",
        PROTEIN: "Protein reminder",
        WORKOUT: "Training reminder",
        MEASUREMENT: "Weekly check-in",
      } as Record<string, string>
    )[kind];
    plan.push({
      id: 410000 + plan.length,
      title: "Mullaji Gym · " + label,
      body,
      at,
      kind,
    });
  }
  for (let n = 0; n < 7; n++) {
    const day = addDays(today, n);
    const start =
        Number(member.reminderStart.slice(0, 2)) * 60 +
        Number(member.reminderStart.slice(3)),
      end =
        Number(member.reminderEnd.slice(0, 2)) * 60 +
        Number(member.reminderEnd.slice(3));
    if (n > 0 || summary.pending.waterMl > 0)
      for (
        let minute = start;
        minute <= end;
        minute += member.waterEveryMinutes
      )
        add(
          day,
          `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
          "WATER",
          n === 0
            ? `${summary.pending.waterMl} mL remains in your water log when this reminder was updated. Drink to your needs, then log it.`
            : "Time for a water check-in. Drink to your needs, then log it."
        );
    if (n > 0 || summary.pending.proteinGrams > 0)
      for (const time of member.proteinReminderTimes || ["19:00"])
        add(
          day,
          time,
          "PROTEIN",
          n === 0
            ? `${summary.pending.proteinGrams} g remains against your protein target when this reminder was updated. Check your meals and log what you ate.`
            : "Check your food log and personal protein target."
        );
    if (
      member.days.includes(weekday(day)) &&
      !items.some(
        i =>
          i.type === "workout" &&
          i.data.date === day &&
          i.data.status === "COMPLETED"
      )
    )
      add(
        day,
        member.trainingTime,
        "WORKOUT",
        "Your planned training session is ready when you are."
      );
    if (day >= summary.nextCheckIn)
      add(
        day,
        member.measurementTime || "09:00",
        "MEASUREMENT",
        "Your weekly weight measurement is due. Save this week’s check-in to update your progress."
      );
  }
  return plan.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 60);
}
