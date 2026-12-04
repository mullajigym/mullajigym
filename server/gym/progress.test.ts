import { describe, expect, it } from "vitest";
import {
  buildWorkoutProgress,
  type WorkoutProgressLog,
} from "../../shared/workout-progress";

const row = (
  id: number,
  performedOn: string,
  weightKg: string | number | null,
  reps: number,
  exercise = "Bench press",
  sets = 3
): WorkoutProgressLog => ({ id, performedOn, weightKg, reps, exercise, sets });
const weekly = (
  logs: WorkoutProgressLog[],
  week = "2026-11-09",
  today = "2026-12-03"
) => buildWorkoutProgress(logs, { view: "weekly", week }, today);
const monthly = (
  logs: WorkoutProgressLog[],
  month = "2026-05",
  today = "2026-07-31"
) => buildWorkoutProgress(logs, { view: "monthly", month }, today);

describe("Private workout progress calculation", () => {
  it("compares actual per-set load × reps: 50 × 8 to 55 × 10 is +37.5%, +5kg and +2 reps", () => {
    const result = weekly([
      row(1, "2026-11-02", 50, 8, "Bench press", 8),
      row(2, "2026-11-09", 55, 10, "Bench press", 2),
    ]);
    const exercise = result.exercises[0];
    expect(exercise.status).toBe("comparable");
    expect(exercise.baseline?.representative).toMatchObject({
      id: 1,
      weightKg: 50,
      reps: 8,
      sets: 8,
      loadTimesReps: 400,
    });
    expect(exercise.current?.representative).toMatchObject({
      id: 2,
      weightKg: 55,
      reps: 10,
      sets: 2,
      loadTimesReps: 550,
    });
    expect(exercise).toMatchObject({
      kgDelta: 5,
      repsDelta: 2,
      loadTimesRepsDelta: 150,
      percentChange: 37.5,
    });
    expect(result.timezone).toBe("Asia/Kolkata");
    expect(result.metric).toMatch(/weight lifted per set/i);
  });

  it("selects the highest valid product without multiplying by number of sets", () => {
    const exercise = weekly([
      row(1, "2026-11-02", 50, 8, "Bench press", 100),
      row(2, "2026-11-03", 45, 10, "Bench press", 1),
      row(3, "2026-11-09", 55, 10),
    ]).exercises[0];
    expect(exercise.baseline?.representative?.id).toBe(2);
    expect(exercise.baseline?.representative?.loadTimesReps).toBe(450);
    expect(exercise.percentChange).toBeCloseTo((100 * (550 - 450)) / 450, 10);
  });

  it("has an input-order-independent deterministic tie-break by kg, reps, earlier date and lower id", () => {
    const logs = [
      row(8, "2026-11-02", 40, 10),
      row(7, "2026-11-03", 50, 8),
      row(6, "2026-11-02", 50, 8),
      row(5, "2026-11-02", 50, 8),
      row(9, "2026-11-09", 55, 10),
    ];
    const forward = weekly(logs),
      reverse = weekly([...logs].reverse());
    expect(forward.exercises[0].baseline?.representative?.id).toBe(5);
    expect(reverse).toEqual(forward);
    expect(logs.map(log => log.id)).toEqual([8, 7, 6, 5, 9]);
  });

  it("uses the immediately previous Monday-start calendar week rather than the last logged week", () => {
    const logs = [row(1, "2026-10-26", 50, 8), row(2, "2026-11-09", 55, 10)];
    const result = weekly(logs),
      exercise = result.exercises[0];
    expect(result.period.baseline?.weekStart).toBe("2026-11-02");
    expect(exercise).toMatchObject({
      status: "not_enough_data",
      reasonCode: "missing_baseline",
      percentChange: null,
      kgDelta: null,
      repsDelta: null,
    });
    expect(exercise.current?.representative?.id).toBe(2);
  });

  it("keeps missing current/baseline periods as not enough data rather than false declines", () => {
    const result = weekly([
      row(1, "2026-11-02", 70, 5, "Squat"),
      row(2, "2026-11-09", 100, 3, "Deadlift"),
    ]);
    const squat = result.exercises.find(
      exercise => exercise.exerciseKey === "squat"
    )!;
    const deadlift = result.exercises.find(
      exercise => exercise.exerciseKey === "deadlift"
    )!;
    expect(squat).toMatchObject({
      status: "not_enough_data",
      reasonCode: "missing_current",
      percentChange: null,
    });
    expect(deadlift).toMatchObject({
      status: "not_enough_data",
      reasonCode: "missing_baseline",
      percentChange: null,
    });
  });

  it("marks the current IST week so far and excludes records after gym today", () => {
    const result = weekly(
      [
        row(1, "2026-11-27", 50, 8),
        row(2, "2026-12-02", 55, 10),
        row(3, "2026-12-05", 1000, 100),
      ],
      "2026-12-01",
      "2026-12-03"
    );
    expect(result.period.current).toMatchObject({
      weekStart: "2026-11-30",
      soFar: true,
    });
    expect(result.exercises[0].current?.representative?.id).toBe(2);
    expect(result.exercises[0].percentChange).toBe(37.5);
  });

  it("clips monthly buckets to the month while weekly comparisons retain full cross-month weeks", () => {
    const logs = [
      row(1, "2026-04-29", 1000, 1),
      row(2, "2026-05-01", 50, 8),
      row(3, "2026-05-04", 60, 5),
      row(4, "2026-05-30", 55, 10),
    ];
    const month = monthly(logs),
      exercise = month.exercises[0];
    expect(exercise.baseline).toMatchObject({
      weekStart: "2026-04-27",
      start: "2026-05-01",
      end: "2026-05-03",
    });
    expect(exercise.baseline?.representative?.id).toBe(2);
    expect(exercise.current).toMatchObject({
      weekStart: "2026-05-25",
      start: "2026-05-25",
      end: "2026-05-31",
    });
    expect(exercise.current?.representative?.id).toBe(4);
    expect(exercise.percentChange).toBe(37.5);
    const week = weekly(logs, "2026-05-04", "2026-07-31").exercises[0];
    expect(week.baseline?.representative?.id).toBe(1);
    expect(week.percentChange).toBe(-70);
  });

  it("resets monthly baselines on rollover and preserves historical reports", () => {
    const may = [row(1, "2026-05-01", 50, 8), row(2, "2026-05-30", 55, 10)];
    const before = monthly(may),
      history = [
        ...may,
        row(3, "2026-06-02", 100, 5),
        row(4, "2026-07-01", 120, 5),
        row(5, "2026-07-15", 125, 6),
      ];
    expect(monthly(history).exercises).toEqual(before.exercises);
    expect(monthly(history).period).toEqual(before.period);
    expect(monthly(history).availableMonths).toContain("2026-05");
    expect(monthly(history, "2026-06").exercises[0]).toMatchObject({
      reasonCode: "single_week",
      percentChange: null,
    });
    const july = monthly(history, "2026-07").exercises[0];
    expect(july.baseline?.representative?.id).toBe(4);
    expect(july.current?.representative?.id).toBe(5);
    expect(july.percentChange).toBe(25);
  });

  it("chooses each exercise's own first and latest logged weeks within a month", () => {
    const report = monthly([
      row(1, "2026-05-01", 50, 8, "Bench press"),
      row(2, "2026-05-30", 55, 10, "Bench press"),
      row(3, "2026-05-12", 100, 5, "Squat"),
      row(4, "2026-05-20", 110, 5, "Squat"),
      row(5, "2026-05-10", 80, 5, "Deadlift"),
    ]);
    const bench = report.exercises.find(
      item => item.exerciseKey === "bench press"
    )!;
    const squat = report.exercises.find(item => item.exerciseKey === "squat")!;
    const deadlift = report.exercises.find(
      item => item.exerciseKey === "deadlift"
    )!;
    expect(bench.percentChange).toBe(37.5);
    expect(squat.baseline?.weekStart).toBe("2026-05-11");
    expect(squat.current?.weekStart).toBe("2026-05-18");
    expect(squat.percentChange).toBe(10);
    expect(deadlift).toMatchObject({
      reasonCode: "single_week",
      percentChange: null,
    });
  });

  it("never divides by a zero/body-weight baseline or treats unweighted current logs as a drop", () => {
    const baselineZero = weekly([
      row(1, "2026-11-02", 0, 10),
      row(2, "2026-11-09", 55, 10),
    ]).exercises[0];
    expect(baselineZero).toMatchObject({
      status: "not_enough_data",
      reasonCode: "zero_baseline",
      percentChange: null,
      kgDelta: null,
    });
    expect(baselineZero.baseline?.representative).toMatchObject({
      weightKg: 0,
      comparable: false,
    });
    const currentZero = weekly([
      row(1, "2026-11-02", 50, 8),
      row(2, "2026-11-09", 0, 10),
    ]).exercises[0];
    expect(currentZero).toMatchObject({
      status: "not_enough_data",
      reasonCode: "unsupported_current",
      percentChange: null,
    });
  });

  it("keeps exercise identity separate and excludes invalid/missing load or rep semantics", () => {
    const logs = [
      row(1, "2026-11-02", 50, 8, " BENCH   press "),
      row(2, "2026-11-09", 55, 10, "bench PRESS"),
      row(3, "2026-11-09", 500, 10, "Incline bench press"),
      row(4, "2026-11-09", -1, 10),
      row(5, "2026-11-09", NaN, 10),
      row(6, "2026-11-09", 1000, 0),
      row(7, "2026-11-09", 1000, 1.5),
      row(8, "2026-11-09", 1000, 10, "Bench press", 0),
      {
        ...row(9, "2026-11-09", null, 10),
        weightLb: 500,
      } as WorkoutProgressLog,
    ];
    const result = weekly(logs),
      bench = result.exercises.find(
        exercise => exercise.exerciseKey === "bench press"
      )!;
    expect(bench.percentChange).toBe(37.5);
    expect(bench.current?.representative?.id).toBe(2);
    expect(
      result.exercises.find(
        exercise => exercise.exerciseKey === "incline bench press"
      )
    ).toMatchObject({ reasonCode: "missing_baseline", percentChange: null });
  });
});
