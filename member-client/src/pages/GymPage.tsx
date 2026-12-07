import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Dumbbell,
  Plus,
  Save,
  ShieldCheck,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { useApp } from "../context.tsx";
import { api } from "../api.ts";
import { type Data, type Item } from "../../shared/domain.ts";
import {
  istDay,
  weekStart,
  exerciseIdentity,
} from "../../shared/gymflow/gym-identity.ts";
import type {
  WorkoutProgressReport,
  ExerciseProgress,
} from "../../shared/gymflow/workout-progress.ts";
import { Card, Heading, Button, Empty, Status } from "../components.tsx";
import TrainingWeek from "./TrainingWeek.tsx";
import ExerciseDemoButton from "../ExerciseDemo.tsx";
import {
  workoutExerciseGroups,
  workoutRouteId,
} from "../../shared/training-plan.ts";
import { exerciseGuide } from "../../shared/exercise-guides.ts";

const gymExercises = [
  "Bench press",
  "Squat",
  "Deadlift",
  "Overhead press",
  "Barbell row",
  "Pull-up",
  "Push-up",
  "Leg press",
];
const number = (value: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
const signed = (value: number) => `${value > 0 ? "+" : ""}${number(value)}`;

export default function GymPage() {
  const ctx = useApp();
  const [tab, setTab] = useState<"workouts" | "progress">(
    ctx.route.endsWith("/progress") ? "progress" : "workouts"
  );
  const [creating, setCreating] = useState(false),
    [selectedId, setSelectedId] = useState<string | null>(
      workoutRouteId(ctx.route)
    );
  const workouts = ctx.state.items.filter(
    i => i.type === "workout" && i.data.kind === "WORKOUT"
  );
  const selected = workouts.find(i => i.id === selectedId);
  useEffect(() => {
    setSelectedId(workoutRouteId(ctx.route));
    setTab(ctx.route.endsWith("/progress") ? "progress" : "workouts");
    if (ctx.route.endsWith("/progress")) setCreating(false);
  }, [ctx.route]);
  const openSession = (id: string) => {
    setCreating(false);
    setSelectedId(id);
    location.hash = "#/gym/session/" + id;
  };
  const showWorkouts = () => {
    setSelectedId(null);
    setTab("workouts");
    location.hash = "#/gym";
  };
  const showProgress = () => {
    setTab("progress");
    setCreating(false);
    location.hash = "#/gym/progress";
  };
  return (
    <>
      <Heading
        title="Your gym workouts"
        subtitle="Plan it. Do it. Save what actually happened."
        action={
          <button
            className="button"
            onClick={() => {
              setCreating(true);
              setSelectedId(null);
              setTab("workouts");
              location.hash = "#/gym";
            }}
          >
            <Plus size={16} />
            Plan workout
          </button>
        }
      />
      <div className="gym-local-notice">
        <ShieldCheck size={19} />
        <div>
          <strong>Your private training record</strong>
          <p>
            Your club workout history and private exercise progress. Confirm
            only the sets you actually complete.
          </p>
        </div>
      </div>
      <div className="page-tabs" role="tablist" aria-label="Gym member views">
        <button
          role="tab"
          aria-selected={tab === "workouts"}
          className={tab === "workouts" ? "selected" : ""}
          onClick={showWorkouts}
        >
          My workouts
        </button>
        <button
          role="tab"
          aria-selected={tab === "progress"}
          className={tab === "progress" ? "selected" : ""}
          onClick={showProgress}
        >
          My Progress
        </button>
      </div>
      {tab === "progress" ? (
        <GymProgress />
      ) : creating ? (
        <WorkoutPlanner onClose={() => setCreating(false)} />
      ) : selected ? (
        <WorkoutSession
          key={selected.id}
          item={selected}
          onBack={showWorkouts}
          onProgress={showProgress}
        />
      ) : (
        <>
          <TrainingWeek onOpen={openSession} />
          <Card>
            <div className="row between">
              <div>
                <p className="eyebrow">ONE PERSONAL TRAINING RECORD</p>
                <h2>Select a workout</h2>
              </div>
              <button className="text-button" onClick={showProgress}>
                View My Progress <ChevronRight size={16} />
              </button>
            </div>
            {workouts.length ? (
              <div className="gym-workout-list">
                {workouts.map(item => (
                  <button
                    className="gym-workout-option"
                    key={item.id}
                    onClick={() => openSession(item.id)}
                  >
                    <span className="tile-icon">
                      <Dumbbell size={21} />
                    </span>
                    <span className="gym-option-copy">
                      <strong>{item.data.title}</strong>
                      <small>
                        {item.data.date} ·{" "}
                        {item.data.sets.filter((s: Data) => s.completed).length}{" "}
                        / {item.data.sets.length} sets confirmed
                      </small>
                      <Status value={item.data.status} />
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              </div>
            ) : (
              <Empty
                title="Choose your own starting point"
                text="Use the suggested day plan above, or create your own workout. No performance history is assumed."
                action={
                  <Button onClick={() => setCreating(true)}>
                    Plan my first workout
                  </Button>
                }
              />
            )}
          </Card>
          <Card>
            <h2>One flow, connected to Mori</h2>
            <div className="gym-flow-steps">
              <span>
                <Dumbbell size={18} />
                Select a workout
              </span>
              <ChevronRight size={15} />
              <span>
                <Save size={18} />
                Log actual sets
              </span>
              <ChevronRight size={15} />
              <span>
                <Check size={18} />
                Finish explicitly
              </span>
              <ChevronRight size={15} />
              <span>
                <TrendingUp size={18} />
                See saved progress
              </span>
            </div>
            <p className="note">
              Finish your session to save completed training. Only confirmed
              sets appear in your exercise progress.
            </p>
          </Card>
        </>
      )}
    </>
  );
}

function WorkoutPlanner({ onClose }: { onClose: () => void }) {
  const ctx = useApp();
  const [title, setTitle] = useState(""),
    [date, setDate] = useState(ctx.today),
    [entries, setEntries] = useState([
      { exercise: "", sets: 3, reps: 8, weight: 0 },
    ]);
  const [error, setError] = useState("");
  const suggestions = [
    ...new Set([...gymExercises, ...ctx.catalog.exercises.map(e => e.name)]),
  ];
  const change = (index: number, key: string, value: string | number) =>
    setEntries(
      entries.map((e, n) => (n === index ? { ...e, [key]: value } : e))
    );
  async function save() {
    if (!title.trim()) throw new Error("Name this workout.");
    if (
      entries.some(
        e =>
          e.exercise.trim().length < 2 ||
          e.sets < 1 ||
          e.sets > 100 ||
          !Number.isInteger(e.sets) ||
          e.reps < 1 ||
          e.reps > 500 ||
          !Number.isInteger(e.reps) ||
          e.weight < 0 ||
          e.weight > 500
      )
    )
      throw new Error(
        "Enter an exercise, 1–100 sets, 1–500 reps and 0–500 kg."
      );
    if (entries.reduce((n, e) => n + e.sets, 0) > 100)
      throw new Error("Keep this workout within 100 planned sets.");
    await ctx.create("workout", {
      title,
      date,
      kind: "WORKOUT",
      sets: entries.flatMap(e =>
        Array.from({ length: e.sets }, () => ({
          exerciseId: exerciseIdentity(e.exercise)
            .replace(/[^a-z0-9]/g, "_")
            .slice(0, 100),
          name: e.exercise.trim().replace(/\s+/g, " "),
          reps: e.reps,
          weight: e.weight,
          completed: false,
        }))
      ),
      notes: "",
    });
    onClose();
  }
  return (
    <Card>
      <form
        onSubmit={e => {
          e.preventDefault();
          setError("");
          void save().catch(e => setError(e.message));
        }}
      >
        <div className="row between">
          <h2>Plan a workout</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close workout planner"
          >
            <X size={20} />
          </button>
        </div>
        <div className="form-grid">
          <label>
            <span>Workout name</span>
            <input
              required
              value={title}
              maxLength={120}
              onChange={e => setTitle(e.target.value)}
            />
          </label>
          <label>
            <span>Workout date</span>
            <input
              type="date"
              required
              value={date}
              onChange={e => setDate(e.target.value)}
            />
          </label>
        </div>
        <datalist id="gym-exercises">
          {suggestions.map(name => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {entries.map((entry, index) => (
          <fieldset className="gym-exercise-entry" key={index}>
            <legend>Exercise {index + 1}</legend>
            <label>
              <span>Exercise</span>
              <input
                required
                list="gym-exercises"
                minLength={2}
                maxLength={100}
                value={entry.exercise}
                onChange={e => change(index, "exercise", e.target.value)}
                placeholder="Choose or enter an exercise"
              />
            </label>
            <div className="gym-load-grid">
              <label>
                <span>Sets</span>
                <input
                  type="number"
                  required
                  min={1}
                  max={100}
                  step={1}
                  value={entry.sets}
                  onChange={e => change(index, "sets", Number(e.target.value))}
                />
              </label>
              <label>
                <span>Planned reps per set</span>
                <input
                  type="number"
                  required
                  min={1}
                  max={500}
                  step={1}
                  value={entry.reps}
                  onChange={e => change(index, "reps", Number(e.target.value))}
                />
              </label>
              <label>
                <span>Planned load (kg)</span>
                <input
                  type="number"
                  required
                  min={0}
                  max={500}
                  step={0.25}
                  value={entry.weight}
                  onChange={e =>
                    change(index, "weight", Number(e.target.value))
                  }
                />
              </label>
            </div>
            {entries.length > 1 && (
              <button
                type="button"
                className="text-button danger"
                onClick={() =>
                  setEntries(entries.filter((_, n) => n !== index))
                }
              >
                Remove exercise
              </button>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          className="button secondary"
          onClick={() =>
            setEntries([
              ...entries,
              { exercise: "", sets: 3, reps: 8, weight: 0 },
            ])
          }
        >
          <Plus size={16} />
          Add another exercise
        </button>
        <p className="note">
          These are planned values, not completed reps. Confirm each set only
          after doing it. Use 0 kg for body-weight logging; use a consistent
          kg/load convention. No pounds, body mass, time or notes are inferred
          as lifted weight.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="button" disabled={ctx.busy}>
            Save planned workout
          </button>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}

function WorkoutSession({
  item,
  onBack,
  onProgress,
}: {
  item: Item;
  onBack: () => void;
  onProgress: () => void;
}) {
  const ctx = useApp();
  const [sets, setSets] = useState<Data[]>(
    item.data.sets.map((s: Data) => ({ ...s }))
  );
  const [error, setError] = useState(""),
    [editing, setEditing] = useState(false);
  useEffect(() => {
    setSets(item.data.sets.map((s: Data) => ({ ...s })));
  }, [item.version]);
  const finished = item.data.status === "COMPLETED";
  const change = (n: number, key: string, value: number | boolean) =>
    setSets(sets.map((s, i) => (i === n ? { ...s, [key]: value } : s)));
  async function save(finish = false) {
    setError("");
    try {
      if (sets.some(s => s.completed && s.reps < 1))
        throw new Error("Completed sets need actual positive reps.");
      await ctx.update(item, { ...item.data, sets });
      if (finish) await ctx.act(item.id, "complete");
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <button className="text-button" onClick={onBack}>
        <ArrowLeft size={16} />
        All my workouts
      </button>
      <Card>
        <div className="row between">
          <div>
            <p className="eyebrow">{item.data.date}</p>
            <h2>{item.data.title}</h2>
          </div>
          <Status value={item.data.status} />
        </div>
        {item.data.sourceNotice && (
          <p role="status" className="note">
            {item.data.sourceNotice}
          </p>
        )}
        {item.data.status === "PENDING" && (
          <>
            <p className="muted">
              Your plan is saved. Watch the demonstrations, then record only the
              sets you actually do.
            </p>
            <ul className="gym-session-plan">
              {workoutExerciseGroups(sets).map(exercise => (
                <li key={exercise.name}>
                  <div>
                    <strong>{exercise.name}</strong>
                    <small>
                      {exercise.indices.length} sets × {exercise.reps.join("–")}{" "}
                      reps
                      {exerciseGuide(exercise.name)?.perSide
                        ? " per " + exerciseGuide(exercise.name)!.perSide
                        : ""}
                    </small>
                  </div>
                  <ExerciseDemoButton name={exercise.name} />
                </li>
              ))}
            </ul>
            <Button
              disabled={ctx.busy || item.data.date > ctx.today}
              onClick={() =>
                void ctx.act(item.id, "start").catch(e => setError(e.message))
              }
            >
              Start workout
            </Button>
            {item.data.date > ctx.today && (
              <p className="gym-session-notice">
                Scheduled for {item.data.date}. Logging opens on that day.
              </p>
            )}
          </>
        )}
        {item.data.status !== "PENDING" && (
          <>
            <p className="muted">
              {finished
                ? "A completed workout, saved to your account."
                : "Log the actual reps and kg for each set. Planned values can be corrected before confirmation."}
            </p>
            <div className="gym-saved-summary">
              <Check size={17} />
              {sets.filter(s => s.completed).length} of {sets.length} sets
              confirmed{finished ? " · workout finished" : ""}
            </div>
            <div className="gym-set-list">
              {workoutExerciseGroups(sets).map(exercise => (
                <section className="gym-logged-exercise" key={exercise.name}>
                  <div className="gym-exercise-heading">
                    <h3>{exercise.name}</h3>
                    <ExerciseDemoButton name={exercise.name} />
                  </div>
                  {exerciseGuide(exercise.name)?.perSide && (
                    <p className="note">
                      Repetitions are per{" "}
                      {exerciseGuide(exercise.name)!.perSide}. Keep your
                      convention consistent.
                    </p>
                  )}
                  {exercise.indices.map((n, within) => {
                    const set = sets[n];
                    return (
                      <fieldset
                        className="gym-set-entry"
                        key={n}
                        disabled={ctx.busy || (finished && !editing)}
                      >
                        <legend>
                          {exercise.name} · Set {within + 1}
                        </legend>
                        <div className="gym-load-grid">
                          <label>
                            <span>Actual reps</span>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              step={1}
                              value={set.reps}
                              onChange={e =>
                                change(n, "reps", Number(e.target.value))
                              }
                            />
                          </label>
                          <label>
                            <span>Actual load (kg)</span>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              step={0.25}
                              value={set.weight}
                              onChange={e =>
                                change(n, "weight", Number(e.target.value))
                              }
                            />
                          </label>
                          <label className="check-label">
                            <input
                              type="checkbox"
                              checked={set.completed}
                              onChange={e =>
                                change(n, "completed", e.target.checked)
                              }
                            />
                            <span>Completed set {n + 1}</span>
                          </label>
                        </div>
                      </fieldset>
                    );
                  })}
                </section>
              ))}
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {finished && !editing ? (
              <div className="actions">
                <Button onClick={onProgress}>View My Progress</Button>
                {item.data.sourceReadOnly ? (
                  <a className="button secondary" href="/club-records/?memberApp=1">
                    Review original club record
                  </a>
                ) : (
                  <Button secondary onClick={() => setEditing(true)}>
                    Correct saved sets
                  </Button>
                )}
              </div>
            ) : (
              <div className="actions">
                <Button disabled={ctx.busy} onClick={() => void save()}>
                  Save workout progress
                </Button>
                {!finished && (
                  <Button
                    secondary
                    disabled={ctx.busy}
                    onClick={() => void save(true)}
                  >
                    Finish workout
                  </Button>
                )}
              </div>
            )}
            <p className="note">
              Saved progress and reports use these same sets. Finishing twice
              will not duplicate your workout. Corrections update your exercise
              progress.
            </p>
          </>
        )}
        {error && item.data.status === "PENDING" && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </Card>
    </>
  );
}

function GymProgress() {
  const ctx = useApp();
  const today = istDay();
  const [view, setView] = useState<"weekly" | "monthly">("weekly"),
    [week, setWeek] = useState(weekStart(today)),
    [month, setMonth] = useState(today.slice(0, 7));
  const [data, setData] = useState<{
      report: WorkoutProgressReport;
      personalRecords: Data[];
    } | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api(
      "/gym/progress?" +
        new URLSearchParams(
          view === "weekly" ? { view, week } : { view, month }
        )
    )
      .then(value => {
        if (active) setData(value);
      })
      .catch(e => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [view, week, month, ctx.state.items]);
  return (
    <>
      <Card>
        <div className="row">
          <ShieldCheck size={20} />
          <span className="badge">Private to your Mullaji Gym account</span>
        </div>
        <h2>Workout progress</h2>
        <p className="muted">
          Compare your saved training. This is change in logged kg × reps per
          set, not a strength-gain claim.
        </p>
        <div className="form-grid">
          <label>
            <span>Compare by</span>
            <select
              value={view}
              onChange={e => setView(e.target.value as "weekly" | "monthly")}
            >
              <option value="weekly">Calendar week</option>
              <option value="monthly">Calendar month</option>
            </select>
          </label>
          {view === "weekly" ? (
            <label>
              <span>Selected week</span>
              <input
                type="date"
                max={today}
                value={week}
                onChange={e => setWeek(e.target.value)}
              />
            </label>
          ) : (
            <label>
              <span>Selected month</span>
              <input
                type="month"
                max={today.slice(0, 7)}
                value={month}
                onChange={e => setMonth(e.target.value)}
              />
            </label>
          )}
        </div>
        <p className="note">
          Gym comparison calendar: Asia/Kolkata (IST), Monday-start weeks, as in
          the source. Missed periods stay blank; body-weight measurements and 0
          kg sets never become externally loaded percentage baselines. Your
          profile timezone is retained separately.
        </p>
      </Card>
      {loading ? (
        <Card>
          <p role="status">Loading your saved workout progress…</p>
        </Card>
      ) : error ? (
        <Card>
          <p role="alert" className="error">
            {error}
          </p>
        </Card>
      ) : data?.report.exercises.length ? (
        data.report.exercises.map(exercise => (
          <ExerciseProgressCard
            key={exercise.exerciseKey}
            exercise={exercise}
            monthly={view === "monthly"}
          />
        ))
      ) : (
        <Card>
          <Empty
            title="Your progress starts with a real set"
            text="Finish a workout with confirmed sets. This view uses those saved records; it does not ask you to log the same workout again."
          />
        </Card>
      )}
      {!loading && data && (
        <Card>
          <div className="row">
            <Trophy size={21} />
            <h2>Your personal records</h2>
          </div>
          <p className="muted">
            Heaviest saved load per exercise; ties use the most reps at that
            load. Body-weight logs remain explicitly 0 kg.
          </p>
          {data.personalRecords.length ? (
            data.personalRecords.map(pr => (
              <div className="diagnostic-row" key={pr.exercise}>
                <strong>{pr.exercise}</strong>
                <span>
                  {pr.weightKg === 0
                    ? "Body weight"
                    : number(pr.weightKg) + " kg"}{" "}
                  × {pr.reps} reps · {pr.performedOn}
                </span>
              </div>
            ))
          ) : (
            <p className="muted">No completed strength sets yet.</p>
          )}
        </Card>
      )}
    </>
  );
}
function ExerciseProgressCard({
  exercise,
  monthly,
}: {
  exercise: ExerciseProgress;
  monthly: boolean;
}) {
  const comparable =
    exercise.status === "comparable" && exercise.percentChange !== null;
  return (
    <Card>
      <div className="row between">
        <h2>{exercise.exercise}</h2>
        <span className="badge">kg · reps per set</span>
      </div>
      <div className="gym-periods">
        {[
          [
            monthly
              ? "Baseline · first logged week"
              : "Baseline · previous calendar week",
            exercise.baseline,
          ],
          [
            monthly
              ? "Current · latest logged week"
              : "Current · selected calendar week",
            exercise.current,
          ],
        ].map(([label, raw]) => {
          const period = raw as ExerciseProgress["baseline"];
          const set = period?.representative;
          return (
            <section className="gym-period" key={String(label)}>
              <h3>{String(label)}</h3>
              {period && (
                <p className="muted">
                  {period.start} – {period.end}
                  {period.soFar ? " · so far" : ""}
                </p>
              )}
              {set ? (
                <>
                  <p className="gym-set-number">
                    {number(set.weightKg)} kg <small>× {set.reps} reps</small>
                  </p>
                  <p className="muted">Logged {set.performedOn}</p>
                  <dl>
                    <div>
                      <dt>Logged kg × reps</dt>
                      <dd>{number(set.loadTimesReps)}</dd>
                    </div>
                    <div>
                      <dt>Sets in that log</dt>
                      <dd>{set.sets}</dd>
                    </div>
                  </dl>
                </>
              ) : (
                <p className="muted">
                  No comparable set logged in this period.
                </p>
              )}
            </section>
          );
        })}
      </div>
      {comparable ? (
        <div className="gym-change-summary">
          <div>
            <p className="eyebrow">CHANGE IN WEIGHT LIFTED PER SET</p>
            <strong>{signed(exercise.percentChange!)}%</strong>
            <p className="muted">Based on logged kg × reps</p>
          </div>
          <dl>
            <div>
              <dt>Weight difference</dt>
              <dd>{signed(exercise.kgDelta!)} kg</dd>
            </div>
            <div>
              <dt>Repetition difference</dt>
              <dd>{signed(exercise.repsDelta!)} reps</dd>
            </div>
            <div>
              <dt>kg × reps difference</dt>
              <dd>{signed(exercise.loadTimesRepsDelta!)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="gym-insufficient" role="status">
          <strong>Not enough comparable data</strong>
          <p>{exercise.reason}</p>
        </div>
      )}
    </Card>
  );
}
