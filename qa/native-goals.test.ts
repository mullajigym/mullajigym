import { describe, it, expect } from "vitest";
import {
  weightGoal,
  monthlyGoalProgress,
} from "../member-client/shared/weight-goal";
import { memberReminderPlan } from "../member-client/shared/member-reminders";
import { memberSchema } from "../server/member-app/profile-schema";
const member = {
  age: 30,
  sex: "MALE",
  activity: "LIGHT",
  goal: "LEAN",
  initialKg: 80,
  initialCm: 180,
  goalKg: 70,
  goalBaselineKg: 80,
  goalStartedOn: "2026-12-01",
  startedOn: "2026-12-01",
  trainingPlan: "FULL2",
  days: [1, 4],
  frequency: 2,
  reminderStart: "08:00",
  reminderEnd: "20:00",
  waterEveryMinutes: 120,
  trainingTime: "18:00",
  proteinReminderTimes: ["09:30", "14:30", "19:30"],
  measurementTime: "10:00",
};
const profile = {
  timezone: "Asia/Kolkata",
  quietEnabled: true,
  quietStart: "22:00",
  quietEnd: "07:00",
};
const measurement = (date: string, kg: number) => ({
  id: date,
  type: "weight",
  version: 1,
  createdAt: date,
  updatedAt: date,
  data: { date, kg, heightCm: 180 },
});
describe("personal targets and weekly measurements", () => {
  it("requires valid persisted goal and reminder inputs while supporting earlier profiles", () => {
    const { startedOn: _s, ...input } = member;
    expect(memberSchema.parse(input).goalKg).toBe(70);
    expect(memberSchema.safeParse({ ...input, goalKg: 3 }).success).toBe(false);
    expect(
      memberSchema.safeParse({ ...input, proteinReminderTimes: ["25:00"] })
        .success
    ).toBe(false);
    expect(
      memberSchema.parse({ ...input, goalKg: undefined }).goalKg
    ).toBeNull();
  });
  it("tracks movement toward gain, loss and maintenance goals without rewarding overshoot", () => {
    expect(
      weightGoal(member, [measurement("2026-12-08", 75)], "2026-12-08")?.percent
    ).toBe(50);
    expect(
      weightGoal(
        { ...member, goalKg: 90 },
        [measurement("2026-12-08", 85)],
        "2026-12-08"
      )?.percent
    ).toBe(50);
    expect(
      weightGoal(
        { ...member, goalKg: 80 },
        [measurement("2026-12-08", 80)],
        "2026-12-08"
      )?.achieved
    ).toBe(true);
    expect(
      weightGoal(member, [measurement("2026-12-08", 60)], "2026-12-08")?.percent
    ).toBe(0);
  });
  it("public goals need separated check-ins and expose no exact measurements", () => {
    const rows = [measurement("2026-12-01", 80), measurement("2026-12-08", 75)];
    expect(monthlyGoalProgress(member, rows, "2026-12")).toEqual({
      percent: 50,
      label: "50% toward personal goal",
    });
    expect(
      monthlyGoalProgress(member, [rows[0]], "2026-12").percent
    ).toBeNull();
    expect(
      monthlyGoalProgress({ ...member, goalKg: 45 }, rows, "2026-12").percent
    ).toBeNull();
  });
  it("selected protein times and water interval reach the actual notification plan", () => {
    const plan = memberReminderPlan(
      member,
      profile,
      [],
      new Date("2026-12-08T01:00:00Z")
    );
    expect(
      plan
        .filter(n => n.kind === "PROTEIN")
        .slice(0, 3)
        .map(n => n.at)
    ).toEqual([
      "2026-12-08T04:00:00.000Z",
      "2026-12-08T09:00:00.000Z",
      "2026-12-08T14:00:00.000Z",
    ]);
    expect(
      plan.some(n => n.kind === "WATER" && n.at === "2026-12-08T02:30:00.000Z")
    ).toBe(true);
  });
  it("an overdue weekly measurement remains scheduled until a check-in is saved", () => {
    const now = new Date("2026-12-10T06:00:00Z");
    const overdue = memberReminderPlan(member, profile, [], now);
    expect(
      overdue.some(
        n => n.kind === "MEASUREMENT" && n.at === "2026-12-11T04:30:00.000Z"
      )
    ).toBe(true);
    const fresh = memberReminderPlan(
      member,
      profile,
      [measurement("2026-12-10", 79)],
      now
    );
    expect(fresh.some(n => n.kind === "MEASUREMENT")).toBe(false);
  });
  it("completed intake suppresses today's water/protein alerts and quiet hours are retained", () => {
    const items = [
      {
        ...measurement("2026-12-08", 80),
        type: "water",
        data: { date: "2026-12-08", amountMl: 3000 },
      },
      {
        ...measurement("2026-12-08", 80),
        id: "food",
        type: "food",
        data: { date: "2026-12-08", protein: 300, kcal: 2000 },
      },
    ];
    const plan = memberReminderPlan(
      { ...member, proteinReminderTimes: ["23:00"] },
      profile,
      items,
      new Date("2026-12-08T01:00:00Z")
    );
    expect(plan.some(n => n.kind === "PROTEIN")).toBe(false);
    expect(
      plan.some(n => n.kind === "WATER" && n.at.startsWith("2026-12-08"))
    ).toBe(false);
  });
});
