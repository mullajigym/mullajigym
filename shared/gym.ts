export type GymRole = "admin" | "frontdesk" | "member";
export type GymAccount = {
  id: number;
  name: string;
  login: string;
  role: GymRole;
  memberId: number | null;
  hasMemberProfile?: boolean;
  fitnessAccountId?: number;
};
export const roleLabel = {
  admin: "Administrator",
  frontdesk: "Front desk",
  member: "Member",
};
export const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
export function istDay(value: Date | string = new Date()) {
  const date = new Date(value);
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
export const istTime = (value: Date | string) =>
  new Date(value).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  });
export const dateLabel = (value: string) =>
  new Date(`${value.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function monthDue(firstDue: string, offset: number) {
  const [year, month, day] = firstDue.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + offset, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
// The joining charge covers the joining calendar month. Keep the original
// due-date anchor so a short month does not permanently change its day-of-month.
export function monthlyStartOffset(joinedOn: string, dueDateAnchor: string) {
  const [joinedYear, joinedMonth] = joinedOn.split("-").map(Number);
  const [anchorYear, anchorMonth] = dueDateAnchor.split("-").map(Number);
  return Math.max(
    0,
    (joinedYear - anchorYear) * 12 + joinedMonth - anchorMonth + 1
  );
}
export function firstMonthlyDue(joinedOn: string, dueDateAnchor: string) {
  return monthDue(dueDateAnchor, monthlyStartOffset(joinedOn, dueDateAnchor));
}
export const visitMinutes = (start: Date | string, end: Date | string) =>
  Math.max(
    0,
    Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60_000)
  );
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
