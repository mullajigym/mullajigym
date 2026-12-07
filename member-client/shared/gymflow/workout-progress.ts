import { exerciseIdentity, istDay, weekStart } from "./gym-identity.ts";

export type WorkoutProgressLog = {
  id: number;
  exercise: string;
  performedOn: string;
  weightKg: string | number | null;
  reps: number;
  sets: number;
};
export type ProgressSelection =
  | { view: "weekly"; week: string }
  | { view: "monthly"; month: string };
export type ProgressRange = {
  weekStart: string;
  start: string;
  end: string;
  soFar: boolean;
};
export type ProgressSet = {
  id: number;
  exercise: string;
  performedOn: string;
  weightKg: number;
  reps: number;
  sets: number;
  loadTimesReps: number;
  comparable: boolean;
};
export type ProgressPeriod = ProgressRange & {
  loggedEntries: number;
  comparableEntries: number;
  representative: ProgressSet | null;
};
export type ExerciseProgress = {
  exerciseKey: string;
  exercise: string;
  status: "comparable" | "not_enough_data";
  reasonCode: string | null;
  reason: string | null;
  baseline: ProgressPeriod | null;
  current: ProgressPeriod | null;
  kgDelta: number | null;
  repsDelta: number | null;
  loadTimesRepsDelta: number | null;
  percentChange: number | null;
};
export type WorkoutProgressReport = {
  view: "weekly" | "monthly";
  timezone: "Asia/Kolkata";
  metric: "Change in weight lifted per set";
  unit: "kg";
  loadSemantics: "logged_weight_kg_per_set";
  today: string;
  selection: { week?: string; month?: string };
  period: { baseline: ProgressRange | null; current: ProgressRange | null };
  availableWeeks: string[];
  availableMonths: string[];
  exercises: ExerciseProgress[];
};

export function validProgressDay(day: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(day) || day < "1000-01-01")
    return false;
  const date = new Date(`${day}T12:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}
export function shiftProgressDay(day: string, days: number) {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function monthBounds(month: string) {
  const start = `${month}-01`;
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { start, end: date.toISOString().slice(0, 10) };
}
function range(
  monday: string,
  today: string,
  clip?: { start: string; end: string }
): ProgressRange {
  const sunday = shiftProgressDay(monday, 6);
  const start = clip && clip.start > monday ? clip.start : monday;
  const end = clip && clip.end < sunday ? clip.end : sunday;
  return {
    weekStart: monday,
    start,
    end,
    soFar: monday === weekStart(today) && today >= start && today <= end,
  };
}
function sample(log: WorkoutProgressLog): ProgressSet | null {
  // The existing logger has only kg lifted + repetitions per set. No conversion
  // from pounds, time, distance, body mass or unstructured notes is inferred.
  if (
    log.weightKg === null ||
    log.weightKg === undefined ||
    log.weightKg === "" ||
    (typeof log.weightKg !== "string" && typeof log.weightKg !== "number")
  )
    return null;
  if (
    typeof log.weightKg === "string" &&
    !/^\d+(?:\.\d{1,2})?$/.test(log.weightKg.trim())
  )
    return null;
  const kg = Number(log.weightKg);
  const hundredths = Math.round(kg * 100);
  if (
    !Number.isFinite(kg) ||
    kg < 0 ||
    kg > 2000 ||
    Math.abs(kg * 100 - hundredths) > 1e-7 ||
    !Number.isInteger(log.reps) ||
    log.reps < 1 ||
    log.reps > 1000 ||
    !Number.isInteger(log.sets) ||
    log.sets < 1 ||
    log.sets > 100
  )
    return null;
  return {
    id: log.id,
    exercise: log.exercise.trim().replace(/\s+/g, " "),
    performedOn: log.performedOn,
    weightKg: hundredths / 100,
    reps: log.reps,
    sets: log.sets,
    loadTimesReps: (hundredths * log.reps) / 100,
    comparable: kg > 0,
  };
}
// SQL stores hundredths of a kg. Integer scores avoid floating point artefacts
// changing the deterministic representative when decimal products tie.
const setScore = (set: ProgressSet) =>
  Math.round(set.weightKg * 100) * set.reps;
function representative(logs: WorkoutProgressLog[]) {
  return (
    logs
      .map(sample)
      .filter((row): row is ProgressSet => row !== null)
      .sort(
        (a, b) =>
          setScore(b) - setScore(a) ||
          b.weightKg - a.weightKg ||
          b.reps - a.reps ||
          a.performedOn.localeCompare(b.performedOn) ||
          a.id - b.id
      )[0] || null
  );
}
function period(
  logs: WorkoutProgressLog[],
  dates: ProgressRange
): ProgressPeriod {
  const rows = logs.filter(
    log => log.performedOn >= dates.start && log.performedOn <= dates.end
  );
  return {
    ...dates,
    loggedEntries: rows.length,
    comparableEntries: rows.filter(log => sample(log)?.comparable).length,
    representative: representative(rows),
  };
}
function compare(
  exerciseKey: string,
  exercise: string,
  baseline: ProgressPeriod | null,
  current: ProgressPeriod | null,
  singleWeek: boolean
): ExerciseProgress {
  const base = baseline?.representative,
    latest = current?.representative;
  let reasonCode: string | null = null,
    reason: string | null = null;
  if (singleWeek) {
    reasonCode = "single_week";
    reason =
      "Only one logged week in this month. Log a comparable set in another week of the same month to show change.";
  } else if (!base && !latest) {
    reasonCode = "missing_both";
    reason =
      "Neither period has a comparable kg-and-reps set. No percentage is shown.";
  } else if (!base) {
    reasonCode = "missing_baseline";
    reason =
      "The baseline period has no comparable logged set. A missed week is left blank, not treated as a drop.";
  } else if (!latest) {
    reasonCode = "missing_current";
    reason =
      "The current period has no comparable logged set. A missed week is left blank, not treated as a drop.";
  } else if (!base.comparable || base.loadTimesReps === 0) {
    reasonCode = "zero_baseline";
    reason =
      "The baseline is 0 kg/body-weight logging. It cannot be used as an externally loaded baseline, so no percentage is shown.";
  } else if (!latest.comparable) {
    reasonCode = "unsupported_current";
    reason =
      "The current period uses 0 kg/body-weight logging. It is not comparable with the loaded baseline; no drop or percentage is shown.";
  }
  const comparable = reasonCode === null && !!base && !!latest;
  return {
    exerciseKey,
    exercise,
    status: comparable ? "comparable" : "not_enough_data",
    reasonCode,
    reason,
    baseline,
    current,
    kgDelta: comparable
      ? (Math.round(latest!.weightKg * 100) -
          Math.round(base!.weightKg * 100)) /
        100
      : null,
    repsDelta: comparable ? latest!.reps - base!.reps : null,
    loadTimesRepsDelta: comparable
      ? (setScore(latest!) - setScore(base!)) / 100
      : null,
    percentChange: comparable
      ? (100 * (setScore(latest!) - setScore(base!))) / setScore(base!)
      : null,
  };
}

export function buildWorkoutProgress(
  logs: WorkoutProgressLog[],
  selection: ProgressSelection,
  today = istDay()
): WorkoutProgressReport {
  if (!validProgressDay(today)) throw new Error("Choose a valid gym date.");
  if (selection.view === "weekly") {
    if (
      !validProgressDay(selection.week) ||
      weekStart(selection.week) > weekStart(today)
    )
      throw new Error("Choose the current week or a past week.");
  } else if (
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(selection.month) ||
    !validProgressDay(`${selection.month}-01`) ||
    selection.month > today.slice(0, 7)
  ) {
    throw new Error("Choose the current month or a past month.");
  }
  const history = logs
    .filter(
      log =>
        typeof log.exercise === "string" &&
        exerciseIdentity(log.exercise) &&
        validProgressDay(log.performedOn) &&
        log.performedOn <= today
    )
    .sort((a, b) => a.performedOn.localeCompare(b.performedOn) || a.id - b.id);
  const availableWeeks = [
    ...new Set(history.map(log => weekStart(log.performedOn))),
  ]
    .sort()
    .reverse();
  const availableMonths = [
    ...new Set(history.map(log => log.performedOn.slice(0, 7))),
  ]
    .sort()
    .reverse();
  let baselineRange: ProgressRange | null = null,
    currentRange: ProgressRange | null = null;
  let selected: WorkoutProgressLog[];
  let clip: { start: string; end: string } | undefined;
  if (selection.view === "weekly") {
    const monday = weekStart(selection.week);
    currentRange = range(monday, today);
    baselineRange = range(shiftProgressDay(monday, -7), today);
    selected = history.filter(
      log =>
        log.performedOn >= baselineRange!.start &&
        log.performedOn <= currentRange!.end
    );
  } else {
    clip = monthBounds(selection.month);
    selected = history.filter(
      log => log.performedOn >= clip!.start && log.performedOn <= clip!.end
    );
  }
  const groups = new Map<string, WorkoutProgressLog[]>();
  for (const log of selected) {
    const key = exerciseIdentity(log.exercise);
    const rows = groups.get(key) || [];
    rows.push(log);
    groups.set(key, rows);
  }
  const exercises = [...groups.entries()]
    .map(([key, rows]) => {
      const exercise = rows[0].exercise.trim().replace(/\s+/g, " ");
      if (selection.view === "weekly")
        return compare(
          key,
          exercise,
          period(rows, baselineRange!),
          period(rows, currentRange!),
          false
        );
      const weeks = [
        ...new Set(rows.map(log => weekStart(log.performedOn))),
      ].sort();
      return compare(
        key,
        exercise,
        period(rows, range(weeks[0], today, clip)),
        period(rows, range(weeks[weeks.length - 1], today, clip)),
        weeks.length === 1
      );
    })
    .sort((a, b) => a.exerciseKey.localeCompare(b.exerciseKey));
  return {
    view: selection.view,
    timezone: "Asia/Kolkata",
    metric: "Change in weight lifted per set",
    unit: "kg",
    loadSemantics: "logged_weight_kg_per_set",
    today,
    selection:
      selection.view === "weekly"
        ? { week: weekStart(selection.week) }
        : { month: selection.month },
    period: { baseline: baselineRange, current: currentRange },
    availableWeeks,
    availableMonths,
    exercises,
  };
}
