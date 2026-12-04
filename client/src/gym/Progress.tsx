import { useState } from "react";
import { Plus, Trophy } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, weekStart } from "@shared/gym";
import {
  Empty,
  fail,
  Modal,
  monthLabel,
  type Profile,
  Stat,
  useRefresh,
} from "./common";

export function Progress({
  profile,
  month,
  memberId,
}: {
  profile: Profile;
  month: string;
  memberId?: number;
}) {
  const [editing, setEditing] = useState<Profile["weights"][number] | "new">();
  const rows = profile.weights.filter(entry =>
    entry.measuredOn.startsWith(month)
  );
  const difference =
    rows.length > 1
      ? Number(rows[rows.length - 1].kg) - Number(rows[0].kg)
      : null;
  const points: { date: string; kg: number | null }[] = [];
  const cursor = new Date(`${weekStart(`${month}-01`)}T12:00:00Z`);
  const final = new Date(`${month}-01T12:00:00Z`);
  final.setUTCMonth(final.getUTCMonth() + 1);
  final.setUTCDate(0);
  while (cursor <= final) {
    const week = cursor.toISOString().slice(0, 10);
    const reading = rows.find(entry => entry.weekStart === week);
    points.push({
      date:
        reading?.measuredOn || (week < `${month}-01` ? `${month}-01` : week),
      kg: reading ? Number(reading.kg) : null,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return (
    <>
      <div className="gx-stats">
        <Stat
          label="Latest in selected month"
          value={rows.length ? `${Number(rows[rows.length - 1].kg)} kg` : "—"}
          accent
        />
        <Stat
          label="First reading"
          value={rows.length ? `${Number(rows[0].kg)} kg` : "—"}
        />
        <Stat
          label="Monthly change"
          value={
            difference === null
              ? "—"
              : `${difference > 0 ? "+" : ""}${Number(difference.toFixed(2))} kg`
          }
          detail={
            difference === null
              ? "At least two readings needed"
              : "Latest minus first reading"
          }
        />
        <Stat
          label="Weekly entries"
          value={rows.length}
          detail={monthLabel(month)}
        />
      </div>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Weight over time</h2>
            <p>
              One optional entry per week, Monday–Sunday in IST. Missed weeks
              stay blank.
            </p>
          </div>
          <button className="gx-btn" onClick={() => setEditing("new")}>
            <Plus size={17} />
            Log weight
          </button>
        </div>
        {rows.length ? (
          <div className="gx-weight-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={points}
                margin={{ top: 20, right: 24, bottom: 12, left: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#e4e8df"
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={date =>
                    dateLabel(date).split(" ").slice(0, 2).join(" ")
                  }
                  tick={{ fontSize: 12 }}
                />
                <YAxis
                  domain={["dataMin - 1", "dataMax + 1"]}
                  tick={{ fontSize: 12 }}
                  unit=" kg"
                  width={72}
                />
                <Tooltip
                  labelFormatter={date => dateLabel(String(date))}
                  formatter={value => [`${value} kg`, "Weight"]}
                />
                <Line
                  dataKey="kg"
                  type="linear"
                  stroke="#6b9218"
                  strokeWidth={3}
                  connectNulls={false}
                  dot={{ r: 5, fill: "#c5ee53", strokeWidth: 2 }}
                  activeDot={{ r: 7 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <Empty>
            No weigh-ins in {monthLabel(month)}. Add a reading when you’re
            ready.
          </Empty>
        )}
        <div
          className="gx-table-wrap"
          role="region"
          aria-label="Weekly weigh-ins; scroll horizontally for all columns"
          tabIndex={0}
        >
          <table className="gx-table">
            <thead>
              <tr>
                <th>Week starting</th>
                <th>Reading date</th>
                <th>Weight</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {points.map(point => {
                const entry = rows.find(row => row.measuredOn === point.date);
                return (
                  <tr key={point.date}>
                    <td>{dateLabel(weekStart(point.date))}</td>
                    <td>{entry ? dateLabel(entry.measuredOn) : "—"}</td>
                    <td>{entry ? `${Number(entry.kg)} kg` : "—"}</td>
                    <td>
                      {entry && (
                        <button
                          className="gx-link"
                          onClick={() => setEditing(entry)}
                        >
                          Edit weigh-in
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {editing && (
        <WeightForm
          memberId={memberId}
          entry={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}
function WeightForm({
  memberId,
  entry,
  onClose,
}: {
  memberId?: number;
  entry?: Profile["weights"][number];
  onClose: () => void;
}) {
  const [date, setDate] = useState(entry?.measuredOn || istDay());
  const [kg, setKg] = useState(entry?.kg || "");
  const refresh = useRefresh();
  const save = trpc.gym.saveWeight.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Weekly weight saved");
      onClose();
    },
  });
  return (
    <Modal
      title={entry ? "Edit weekly weight" : "Log weekly weight"}
      onClose={onClose}
    >
      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({ memberId, measuredOn: date, kg: Number(kg) });
        }}
      >
        <div className="gx-form-grid">
          <label className="gx-field">
            Reading date
            <input
              type="date"
              required
              max={istDay()}
              value={date}
              onChange={e => setDate(e.target.value)}
            />
          </label>
          <label className="gx-field">
            Body weight (kg)
            <input
              type="number"
              inputMode="decimal"
              min="1"
              max="500"
              step="0.01"
              required
              value={kg}
              onChange={e => setKg(e.target.value)}
            />
          </label>
        </div>
        <p className="gx-note">
          Week of {dateLabel(weekStart(date))}. Saving another reading in this
          week updates the existing entry.
        </p>
        <div className="gx-form-actions">
          <button className="gx-btn" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save weight"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Workouts({
  profile,
  memberId,
  month,
}: {
  profile: Profile;
  memberId?: number;
  month: string;
}) {
  const [editing, setEditing] = useState<Profile["workouts"][number] | "new">();
  const rows = profile.workouts.filter(log =>
    log.performedOn.startsWith(month)
  );
  return (
    <>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>
              <Trophy size={21} /> Personal records
            </h2>
            <p>
              All-time heaviest lift; ties use the most reps at that weight.
              Body weight is recorded as 0 kg.
            </p>
          </div>
        </div>
        <div className="gx-pr-grid">
          {profile.prs.map(pr => (
            <div className="gx-pr" key={pr.exercise}>
              <Trophy size={19} />
              <span>{pr.exercise}</span>
              <strong>
                {pr.weightKg === 0 ? "Body weight" : `${pr.weightKg} kg`}
                <small> × {pr.reps} reps</small>
              </strong>
              <small>{dateLabel(pr.performedOn)}</small>
            </div>
          ))}
        </div>
        {!profile.prs.length && (
          <Empty>Your first workout will start your PR record.</Empty>
        )}
      </section>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Workout log</h2>
            <p>
              {monthLabel(month)} · Record exercise, sets, repetitions, and
              weight.
            </p>
          </div>
          <button className="gx-btn" onClick={() => setEditing("new")}>
            <Plus size={17} />
            Log workout
          </button>
        </div>
        <div
          className="gx-table-wrap"
          role="region"
          aria-label="Workout log; scroll horizontally for all columns"
          tabIndex={0}
        >
          <table className="gx-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Exercise</th>
                <th>Sets</th>
                <th>Reps per set</th>
                <th>Weight lifted</th>
                <th>Note</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(log => (
                <tr key={log.id}>
                  <td>{dateLabel(log.performedOn)}</td>
                  <td>
                    <b>{log.exercise}</b>
                  </td>
                  <td>{log.sets}</td>
                  <td>{log.reps}</td>
                  <td>
                    {Number(log.weightKg)
                      ? `${Number(log.weightKg)} kg`
                      : "Body weight"}
                  </td>
                  <td>{log.note || "—"}</td>
                  <td>
                    <button className="gx-link" onClick={() => setEditing(log)}>
                      Edit workout
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty>No workouts logged for this month.</Empty>}
      </section>
      {editing && (
        <WorkoutForm
          memberId={memberId}
          entry={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}
function WorkoutForm({
  memberId,
  entry,
  onClose,
}: {
  memberId?: number;
  entry?: Profile["workouts"][number];
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    performedOn: entry?.performedOn || istDay(),
    exercise: entry?.exercise || "",
    sets: entry?.sets || 3,
    reps: entry?.reps || 8,
    weightKg: entry ? Number(entry.weightKg) : 0,
    note: entry?.note || "",
  });
  const refresh = useRefresh();
  const save = trpc.gym.saveWorkout.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Workout saved. PRs updated.");
      onClose();
    },
  });
  return (
    <Modal title={entry ? "Edit workout" : "Log a workout"} onClose={onClose}>
      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({ ...form, memberId, id: entry?.id });
        }}
      >
        <div className="gx-form-grid">
          <label className="gx-field">
            Workout date
            <input
              required
              type="date"
              max={istDay()}
              value={form.performedOn}
              onChange={e => setForm({ ...form, performedOn: e.target.value })}
            />
          </label>
          <label className="gx-field">
            Exercise
            <input
              required
              minLength={2}
              maxLength={100}
              list="gx-exercises"
              placeholder="e.g. Bench press"
              value={form.exercise}
              onChange={e => setForm({ ...form, exercise: e.target.value })}
            />
            <datalist id="gx-exercises">
              {[
                "Bench press",
                "Squat",
                "Deadlift",
                "Overhead press",
                "Barbell row",
                "Pull-up",
                "Push-up",
                "Leg press",
              ].map(exercise => (
                <option key={exercise}>{exercise}</option>
              ))}
            </datalist>
          </label>
          <label className="gx-field">
            Sets
            <input
              required
              type="number"
              inputMode="numeric"
              min="1"
              max="100"
              value={form.sets}
              onChange={e => setForm({ ...form, sets: Number(e.target.value) })}
            />
          </label>
          <label className="gx-field">
            Repetitions per set
            <input
              required
              type="number"
              inputMode="numeric"
              min="1"
              max="1000"
              value={form.reps}
              onChange={e => setForm({ ...form, reps: Number(e.target.value) })}
            />
          </label>
          <label className="gx-field">
            Weight lifted (kg)
            <input
              required
              type="number"
              inputMode="decimal"
              min="0"
              max="2000"
              step="0.25"
              value={form.weightKg}
              onChange={e =>
                setForm({ ...form, weightKg: Number(e.target.value) })
              }
            />
          </label>
        </div>
        <label className="gx-field">
          Private note
          <input
            maxLength={500}
            value={form.note}
            onChange={e => setForm({ ...form, note: e.target.value })}
          />
        </label>
        <p className="gx-note">
          Use 0 kg for a body-weight exercise. Log separate entries when sets
          use different weights or rep counts. Exercise, sets, repetitions, and
          weight lifted are shared on the gym leaderboard. Notes stay private to
          you and the administrator.
        </p>
        <div className="gx-form-actions">
          <button className="gx-btn" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save workout"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
