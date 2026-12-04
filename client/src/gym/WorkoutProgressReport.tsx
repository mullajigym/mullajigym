import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, weekStart } from "@shared/gym";
import { Empty, ErrorBox, Loading, monthLabel, type Outputs } from "./common";
import "./progress-report.css";

type Report = Outputs["progress"]["report"];
type Exercise = Report["exercises"][number];
type Period = NonNullable<Exercise["baseline"]>;
type Range = Pick<Period, "start" | "end" | "soFar">;

const number = (value: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
const delta = (value: number, unit = "") =>
  `${value > 0 ? "+" : ""}${number(value)}${unit}`;
function rangeLabel(period: Range) {
  return `${dateLabel(period.start)} – ${dateLabel(period.end)}${period.soFar ? " · so far" : ""}`;
}

function SetPeriod({
  title,
  period,
}: {
  title: string;
  period: Period | null;
}) {
  const set = period?.representative;
  return (
    <section className="gp-set-period" aria-label={title}>
      <h4>{title}</h4>
      {period && <p className="gp-range">{rangeLabel(period)}</p>}
      {set ? (
        <>
          <strong className="gp-actual-set">
            {number(set.weightKg)} kg{" "}
            <span>
              × {set.reps} {set.reps === 1 ? "rep" : "reps"}
            </span>
          </strong>
          <p className="gp-set-date">Logged {dateLabel(set.performedOn)}</p>
          <dl className="gp-set-details">
            <div>
              <dt>Logged kg × reps</dt>
              <dd>{number(set.loadTimesReps)}</dd>
            </div>
            <div>
              <dt>Sets in that log</dt>
              <dd>{set.sets}</dd>
            </div>
          </dl>
          {!set.comparable && (
            <p className="gp-set-note">
              Zero-kg/body-weight entries are not comparable positive kg × reps
              sets.
            </p>
          )}
        </>
      ) : (
        <p className="gp-no-set">No comparable set logged in this period.</p>
      )}
    </section>
  );
}

function ExerciseCard({
  exercise,
  monthly,
}: {
  exercise: Exercise;
  monthly: boolean;
}) {
  const comparable =
    exercise.status === "comparable" && exercise.percentChange !== null;
  return (
    <article
      className="gx-panel gp-exercise-card"
      aria-label={`${exercise.exercise} progress`}
    >
      <header className="gp-exercise-heading">
        <h3>{exercise.exercise}</h3>
        <span className="gp-unit">kg · reps per set</span>
      </header>
      <div className="gp-set-comparison">
        <SetPeriod
          title={
            monthly
              ? "Baseline · first logged week"
              : "Baseline · previous calendar week"
          }
          period={exercise.baseline}
        />
        <SetPeriod
          title={
            monthly
              ? "Current · latest logged week"
              : "Current · selected calendar week"
          }
          period={exercise.current}
        />
      </div>
      {comparable ? (
        <div
          className="gp-change-summary"
          role="group"
          aria-label={`${exercise.exercise} change`}
        >
          <div className="gp-percent">
            <span>Change in weight lifted per set</span>
            <strong>{delta(exercise.percentChange!)}%</strong>
            <small>Based on logged kg × reps</small>
          </div>
          <dl className="gp-deltas">
            <div>
              <dt>Weight difference</dt>
              <dd>{delta(exercise.kgDelta!, " kg")}</dd>
            </div>
            <div>
              <dt>Repetition difference</dt>
              <dd>{delta(exercise.repsDelta!, " reps")}</dd>
            </div>
            <div>
              <dt>kg × reps difference</dt>
              <dd>{delta(exercise.loadTimesRepsDelta!)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="gp-insufficient" role="status">
          <strong>Not enough comparable data</strong>
          <p>
            {exercise.reason ||
              "Log a comparable set for this exercise in both periods to see a change."}
          </p>
        </div>
      )}
    </article>
  );
}

export function WorkoutProgressReport() {
  const today = istDay();
  const [view, setView] = useState<"weekly" | "monthly">("weekly");
  const [week, setWeek] = useState(weekStart(today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const input =
    view === "weekly" ? ({ view, week } as const) : ({ view, month } as const);
  const query = trpc.gym.progress.report.useQuery(input);
  const report = query.data;

  return (
    <div className="gp-report">
      <section className="gx-panel gp-report-intro">
        <div className="gp-private">
          <LockKeyhole size={17} aria-hidden="true" /> Private to your member
          account
        </div>
        <h2>Workout progress</h2>
        <p>
          Compare the weight and repetitions you logged for one representative
          set of each exercise.
        </p>
        <div className="gp-period-controls">
          <div
            className="gp-view-switch"
            role="group"
            aria-label="Workout report period"
          >
            <button
              type="button"
              className={view === "weekly" ? "is-active" : ""}
              aria-pressed={view === "weekly"}
              onClick={() => setView("weekly")}
            >
              Weekly
            </button>
            <button
              type="button"
              className={view === "monthly" ? "is-active" : ""}
              aria-pressed={view === "monthly"}
              onClick={() => setView("monthly")}
            >
              Monthly
            </button>
          </div>
          {view === "weekly" ? (
            <label className="gx-field gp-period-field">
              Week containing date
              <input
                aria-label="Report week"
                type="date"
                max={today}
                value={week}
                onChange={event =>
                  event.target.value && setWeek(event.target.value)
                }
              />
            </label>
          ) : (
            <label className="gx-field gp-period-field">
              Report month
              <input
                aria-label="Report month"
                type="month"
                max={today.slice(0, 7)}
                value={month}
                onChange={event =>
                  event.target.value && setMonth(event.target.value)
                }
              />
            </label>
          )}
        </div>
        <p className="gp-period-explanation">
          {view === "weekly"
            ? "Selected Monday–Sunday week versus the immediately preceding calendar week. The current week is shown so far."
            : "Each exercise’s latest logged week versus its first logged week in this month. Weeks are clipped at month boundaries, and each new month starts a new baseline."}{" "}
          All dates use Asia/Kolkata (IST).
        </p>
      </section>

      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorBox message={query.error.message} />
      ) : (
        report && (
          <>
            <div
              className="gp-report-period"
              aria-label="Selected progress report"
            >
              <h2>
                {view === "weekly"
                  ? "Weekly comparison"
                  : `${monthLabel(month)} comparison`}
              </h2>
              {report.period.current && (
                <p>Selected week: {rangeLabel(report.period.current)}</p>
              )}
              {report.period.baseline && (
                <p>Previous week: {rangeLabel(report.period.baseline)}</p>
              )}
            </div>
            <div className="gp-exercises">
              {report.exercises.map(exercise => (
                <ExerciseCard
                  key={exercise.exerciseKey}
                  exercise={exercise}
                  monthly={view === "monthly"}
                />
              ))}
            </div>
            {!report.exercises.length && (
              <section className="gx-panel">
                <Empty>
                  No workout sets were logged in these periods. Choose a past
                  week or month, or use your existing Workout Log to add a set.
                </Empty>
              </section>
            )}
          </>
        )
      )}

      <section
        className="gx-panel gp-method"
        aria-label="How workout progress is calculated"
      >
        <h3>How this comparison works</h3>
        <p>
          For each exercise and period, the representative set has the highest
          valid logged kg × reps. Ties use higher kg, then reps, then the
          earliest log date and lowest entry ID. The number of sets is shown for
          context and does not multiply this per-set calculation.
        </p>
        <p className="gp-formula">
          Percent change = 100 × (current − baseline) / baseline, using each
          representative set’s logged kg × reps.
        </p>
        <p>
          Only comparable kg-and-repetition workout records are used.
          Zero-kg/body-weight exercise entries and unsupported records do not
          produce percentages; your body-weight weigh-ins stay in the separate
          Body weight view. Keep equipment and load conventions consistent under
          each exercise name.
        </p>
        <p>
          Your past logs and all-time PRs remain in My workouts. No extra
          logging is needed.
        </p>
      </section>
    </div>
  );
}
