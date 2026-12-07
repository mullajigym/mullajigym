import { useState } from "react";
import { useApp } from "./context.tsx";
import { api } from "./api.ts";
import { Card, Button, PageLink, Heading } from "./components.tsx";
import { memberSummary } from "../shared/member.ts";
import { weightGoal } from "../shared/weight-goal.ts";
import {
  enableMemberReminders,
  previewMemberAlert,
  syncMemberNotifications,
} from "./memberReminders.ts";
import type { Data } from "../shared/domain.ts";

export function DailyTargets() {
  const ctx = useApp(),
    member = ctx.state.member;
  if (!member) return null;
  const s = memberSummary(member, ctx.state.items, ctx.today),
    portion = member.waterPortionMl || 250;
  return (
    <Card className="daily-targets">
      <h2>Your daily targets</h2>
      <p className="muted">
        Based on your saved {s.kg} kg weight and {member.goal.toLowerCase()}{" "}
        goal.
      </p>
      <div className="macro-grid">
        <span>
          <strong>{s.targets.proteinGrams} g</strong>Protein / day
          <small>{Math.round(s.pending.proteinGrams)} g remaining today</small>
        </span>
        <span>
          <strong>{(s.targets.waterMl / 1000).toFixed(1)} L</strong>Drinks / day
          <small>{Math.round(s.pending.waterMl)} mL remaining today</small>
        </span>
        <span>
          <strong>{s.targets.calories ?? "Set target"}</strong>kcal / day
          <small>
            {s.pending.calories === null
              ? "Add a personal target in Profile"
              : Math.round(s.pending.calories) + " kcal remaining today"}
          </small>
        </span>
      </div>
      <p className="note">
        Your {portion} mL glass is a logging guide: about{" "}
        {Math.ceil(s.targets.waterMl / portion)} glasses across the day. Drink
        to thirst and adjust for training, heat and your clinician’s advice; the
        target is editable.
      </p>
      <div className="actions">
        <PageLink to="nutrition">Log protein & water</PageLink>
        <PageLink to="reminders">Choose reminder times</PageLink>
      </div>
    </Card>
  );
}
export function WeightGoalCard() {
  const ctx = useApp(),
    m = ctx.state.member;
  if (!m) return null;
  const s = memberSummary(m, ctx.state.items, ctx.today),
    goal = weightGoal(m, ctx.state.items, ctx.today);
  return (
    <Card className="weight-goal">
      <h2>{s.checkInDue ? "Weekly weigh-in is due" : "Your weight goal"}</h2>
      {goal ? (
        <>
          <p className="member-kpi-value">
            {goal.current} <small>kg now → {goal.goal} kg target</small>
          </p>
          <progress
            max={100}
            value={goal.percent}
            aria-label="Progress toward your weight goal"
          />
          <p className="muted">
            {goal.achieved
              ? "Within 0.5 kg of your target. Keep checking in to follow the trend."
              : `${goal.percent}% toward your goal · ${goal.remaining} kg from target`}
          </p>
        </>
      ) : (
        <p className="muted">
          Set your target weight to start tracking progress.
        </p>
      )}
      <p className="note">
        {s.checkInDue
          ? "Record this week’s weight and height to update your trend and daily targets."
          : `Next weekly measurement: ${s.nextCheckIn}. Use similar conditions each week; daily fluctuations are normal.`}
      </p>
      <PageLink to={goal ? "progress" : "member-profile"}>
        {s.checkInDue ? "Record this week’s weight" : "View weight progress"}
      </PageLink>
    </Card>
  );
}
export function ReminderSettings() {
  const ctx = useApp(),
    m = ctx.state.member;
  const [values, setValues] = useState<Data>({
    reminderStart: m?.reminderStart || "08:00",
    reminderEnd: m?.reminderEnd || "21:00",
    waterEveryMinutes: m?.waterEveryMinutes || 120,
    waterPortionMl: m?.waterPortionMl || 250,
    proteinTimes: (m?.proteinReminderTimes || ["09:00", "13:00", "19:00"]).join(
      ", "
    ),
    measurementTime: m?.measurementTime || "09:00",
    quietStart: ctx.state.profile.quietStart,
    quietEnd: ctx.state.profile.quietEnd,
  });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!m) return null;
  const set = (key: string, value: unknown) =>
    setValues({ ...values, [key]: value });
  async function save(enabled: boolean) {
    setBusy(true);
    setError("");
    try {
      const times = Array.from(
        new Set(
          String(values.proteinTimes)
            .split(",")
            .map(t => t.trim())
            .filter(Boolean)
        )
      ).sort();
      if (
        !times.length ||
        times.length > 5 ||
        times.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))
      )
        throw new Error(
          "Enter one to five protein reminder times, such as 09:00, 13:00, 19:00."
        );
      if (values.reminderStart >= values.reminderEnd)
        throw new Error("Water reminder end must be after the start time.");
      const { startedOn: _s, ...old } = m!;
      const member = {
        ...old,
        reminderStart: values.reminderStart,
        reminderEnd: values.reminderEnd,
        waterEveryMinutes: Number(values.waterEveryMinutes),
        waterPortionMl: Number(values.waterPortionMl),
        proteinReminderTimes: times,
        measurementTime: values.measurementTime,
        reminders: enabled,
        reminderSetupDone: true,
      };
      const profile = {
        ...ctx.state.profile,
        quietEnabled: true,
        quietStart: values.quietStart,
        quietEnd: values.quietEnd,
        intensity:
          enabled && ctx.state.profile.intensity === "OFF"
            ? "BALANCED"
            : ctx.state.profile.intensity,
      };
      let permissionMessage =
        "Reminder preferences saved. Notifications are off.";
      if (enabled)
        permissionMessage = await enableMemberReminders({
          ...ctx.state,
          member,
          profile,
        });
      await api("/profile", "PUT", profile);
      await api("/member/profile", "PUT", member);
      await ctx.refresh();
      ctx.notify(permissionMessage);
      location.hash = "#/home";
    } catch (e) {
      void syncMemberNotifications(ctx.state);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title="Your reminder routine"
        subtitle="CHOOSE WHAT FITS YOUR DAY."
      />
      <Card>
        <h2>Water, protein & weekly measurements</h2>
        <p className="muted">
          All times use {ctx.state.profile.timezone}. Quiet hours suppress
          alerts. Saving food and water updates what remains.
        </p>
        <form
          onSubmit={e => {
            e.preventDefault();
            void save(true);
          }}
        >
          <div className="form-grid">
            {[
              ["reminderStart", "First water reminder"],
              ["reminderEnd", "Last water reminder"],
              ["measurementTime", "Weekly weigh-in reminder time"],
              ["quietStart", "Quiet hours start"],
              ["quietEnd", "Quiet hours end"],
            ].map(([key, label]) => (
              <label key={key}>
                <span>{label}</span>
                <input
                  type="time"
                  required
                  value={values[key]}
                  onChange={e => set(key, e.target.value)}
                />
              </label>
            ))}
            <label>
              <span>Water reminder frequency</span>
              <select
                aria-label="Water reminder frequency"
                value={values.waterEveryMinutes}
                onChange={e => set("waterEveryMinutes", Number(e.target.value))}
              >
                {[60, 90, 120, 180, 240].map(n => (
                  <option key={n} value={n}>
                    Every {n} minutes
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>My glass / bottle size (mL)</span>
              <input
                type="number"
                required
                min={100}
                max={750}
                step={50}
                value={values.waterPortionMl}
                onChange={e => set("waterPortionMl", e.target.value)}
              />
            </label>
            <label>
              <span>Protein reminder times</span>
              <input
                type="text"
                required
                value={values.proteinTimes}
                onChange={e => set("proteinTimes", e.target.value)}
                placeholder="09:00, 13:00, 19:00"
              />
              <small>
                24-hour times separated by commas. Reminders prompt a meal
                check; they are not instructions to take supplements.
              </small>
            </label>
          </div>
          <p className="note">
            Android reminders can run while the app is closed once permission is
            granted. Reopen regularly to renew the schedule. Web reminders
            require the app to stay open.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button className="button" disabled={busy}>
              {busy ? "Saving…" : "Save & enable reminders"}
            </button>
            <Button secondary disabled={busy} onClick={() => void save(false)}>
              Save without notifications
            </Button>
            <Button
              secondary
              onClick={() =>
                void previewMemberAlert().catch(e => setError(e.message))
              }
            >
              Preview sound
            </Button>
          </div>
        </form>
        <PageLink to="home">Back to dashboard</PageLink>
      </Card>
    </>
  );
}
