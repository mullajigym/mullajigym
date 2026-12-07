import { useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import {
  ArrowUpRight,
  CalendarCheck,
  ChevronRight,
  CreditCard,
  Info,
  Shield,
  Target,
  Trophy,
  X,
} from "lucide-react";
import { useApp } from "../context.tsx";
import { api, clubRecordsHref } from "../api.ts";
import { Card, Heading, Button, PageLink } from "../components.tsx";
import { QuickSignInCard } from "./MemberPages.tsx";
import { clubPlan, clubTargets, trainingPlanLabel } from "../../shared/club.ts";
import { bmi, memberSummary } from "../../shared/member.ts";
import { addDays, weekday, type Data } from "../../shared/domain.ts";
import {
  money,
  dateLabel,
  istTime,
} from "../../shared/gymflow/club-helpers.ts";
import {
  enableMemberReminders,
  previewMemberAlert,
  testMemberPhoneAlerts,
} from "../memberReminders.ts";
import { MemberClock, MemberDashboardMetrics } from "./MemberDashboard.tsx";
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const goals = { BULK: "Build muscle", LEAN: "Get lean", FIT: "Stay fit" };
export function ClubSetup() {
  const ctx = useApp(),
    old = ctx.state.member;
  const [p, setP] = useState<Data>({
      age: old?.age || "",
      initialKg: old?.initialKg || "",
      initialCm: old?.initialCm || "",
      goal: old?.goal || "FIT",
      sex: old?.sex || "UNSPECIFIED",
      activity: old?.activity || "SEDENTARY",
      trainingPlan: old?.trainingPlan || "SPLIT3",
    }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setP({ ...p, [k]: v });
  const preview =
    p.initialKg && p.initialCm && p.age
      ? clubTargets(p, Number(p.initialKg), Number(p.initialCm))
      : null;
  async function save() {
    setBusy(true);
    try {
      const { startedOn: _s, ...previous } = old || {};
      await api("/member/profile", "PUT", {
        ...previous,
        ...p,
        frequency: 1,
        days: [1],
      });
      await ctx.refresh();
      location.hash = "#/home";
      ctx.notify("Your club profile and suggested weekly plan are ready.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title={old ? "Your club profile" : "Welcome to Mullaji Gym."}
        subtitle="A SIMPLE START. A PERSONAL PLAN."
      />
      <div className="two-columns">
        <Card>
          <h2>
            {old ? "Choose your weekly split." : "Tell us your starting point."}
          </h2>
          <form
            onSubmit={e => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="form-grid">
              {[
                [
                  "initialKg",
                  old ? "Starting weight (kg)" : "Weight (kg)",
                  30,
                  300,
                ],
                ["initialCm", "Height (cm)", 120, 230],
                ["age", "Age (18+)", 18, 100],
              ].map(([key, label, min, max]) => (
                <label key={String(key)}>
                  <span>{label}</span>
                  <input
                    type="number"
                    required
                    readOnly={!!old && key !== "age"}
                    min={Number(min)}
                    max={Number(max)}
                    step={key === "age" ? 1 : 0.1}
                    value={p[String(key)]}
                    onChange={e => set(String(key), Number(e.target.value))}
                  />
                </label>
              ))}
              <label>
                <span>Calorie equation</span>
                <select
                  aria-label="Calorie equation"
                  value={p.sex}
                  onChange={e => set("sex", e.target.value)}
                >
                  <option value="UNSPECIFIED">Not specified</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                </select>
              </label>
              <label>
                <span>Daily activity</span>
                <select
                  aria-label="Daily activity"
                  value={p.activity}
                  onChange={e => set("activity", e.target.value)}
                >
                  <option value="SEDENTARY">Mostly seated</option>
                  <option value="LIGHT">Lightly active</option>
                  <option value="MODERATE">Moderately active</option>
                  <option value="ACTIVE">Very active</option>
                </select>
              </label>
            </div>
            <fieldset className="member-choices">
              <legend>Your goal</legend>
              {Object.entries(goals).map(([value, label]) => (
                <label
                  className={p.goal === value ? "choice selected" : "choice"}
                  key={value}
                >
                  <input
                    name="goal"
                    type="radio"
                    checked={p.goal === value}
                    onChange={() => set("goal", value)}
                  />
                  <span>
                    <strong>
                      {value === "BULK"
                        ? "Bulk"
                        : value === "LEAN"
                          ? "Lean"
                          : "Fit"}
                    </strong>
                    <small>{label}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label>
              <span>Suggested training week</span>
              <select
                aria-label="Suggested training week"
                value={p.trainingPlan}
                onChange={e => set("trainingPlan", e.target.value)}
              >
                <option value="FULL1">Full body once weekly (Wed)</option>
                <option value="FULL2">
                  Full body twice weekly (Mon / Thu)
                </option>
                <option value="SPLIT3">3 days · Mon / Wed / Fri</option>
                <option value="SPLIT6">6 days · Mon to Sat</option>
              </select>
            </label>
            <p className="note">
              Full body once or twice weekly keeps your original low-frequency
              option. The 3-day split leaves recovery between sessions; the
              6-day split repeats each muscle group twice and suits experienced
              members. Both are editable starting templates; choose comfortable
              loads with your coach.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button" disabled={busy}>
              {busy
                ? "Saving…"
                : old
                  ? "Save club profile"
                  : "Create my profile"}
              <ArrowUpRight size={16} />
            </button>
          </form>
          <p className="note">
            Age, height and activity improve the calorie estimate. If you omit
            the equation input, set a personal calorie target in Profile.
            Starting measurements are retained; current measurements use your
            weekly check-in.
          </p>
        </Card>
        <div>
          <Card>
            <p className="eyebrow">YOUR DAILY STARTING TARGETS</p>
            {preview ? (
              <>
                <div className="club-target-line">
                  <strong>{preview.proteinGrams} g</strong>
                  <span>protein / day</span>
                </div>
                <div className="club-target-line">
                  <strong>
                    {preview.calories
                      ? preview.calories.toLocaleString()
                      : "Set target"}
                  </strong>
                  <span>kcal / day</span>
                </div>
                <div className="club-target-line">
                  <strong>{(preview.waterMl / 1000).toFixed(1)} L</strong>
                  <span>drinks tracking goal / day</span>
                </div>
                <p className="note">
                  BMI {bmi(Number(p.initialKg), Number(p.initialCm))}. These are
                  general starting estimates, not measurements of your energy
                  needs or body fat.
                </p>
              </>
            ) : (
              <p className="muted">
                Enter your measurements to see a suggested target.
              </p>
            )}
          </Card>
          <WeeklyPlan member={p} />
        </div>
      </div>
    </>
  );
}
export function WeeklyPlan({ member }: { member: Data }) {
  const ctx = useApp();
  return (
    <Card>
      <h2>Your suggested week</h2>
      <div className="club-week">
        {Array.from({ length: 7 }, (_, n) => {
          const current = weekday(ctx.today),
            monday = addDays(ctx.today, -((current + 6) % 7)),
            date = addDays(monday, n),
            plan = clubPlan(member, date);
          return (
            <div key={date} className={date === ctx.today ? "today" : ""}>
              <span>{dayNames[weekday(date)]}</span>
              <strong>{plan?.title || "Recovery / gentle movement"}</strong>
              {date === ctx.today && <span className="badge">Today</span>}
            </div>
          );
        })}
      </div>
      <p className="note">
        Start with two controlled sets per exercise. The exact split is a club
        template; research supports regular training of all major muscle groups,
        not one universally best pairing. Recovery and weekly volume matter.
      </p>
    </Card>
  );
}
export function ClubHome() {
  const ctx = useApp(),
    m = ctx.state.member!,
    c = ctx.state.club;
  const s = memberSummary(m, ctx.state.items, ctx.today);
  let next = ctx.today;
  for (let n = 0; n < 8; n++) {
    const d = addDays(ctx.today, n);
    if (clubPlan(m, d)) {
      next = d;
      break;
    }
  }
  const plan = clubPlan(m, next)!;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const prepare = async () => {
    setBusy(true);
    try {
      await api("/member/workout", "POST", { date: next });
      await ctx.refresh();
      location.hash = "#/gym";
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Heading
        title={`Welcome, ${ctx.state.profile.displayName.split(" ")[0]}.`}
        subtitle="MULLAJI GYM · MEMBERS CLUB"
      />
      <MemberClock
        timezone={ctx.state.profile.timezone}
        refresh={ctx.refresh}
      />
      <div className="member-hero dashboard-hero">
        <div>
          <p className="eyebrow">
            {next === ctx.today ? "TODAY’S SESSION" : "YOUR NEXT SESSION"}
          </p>
          <h2>{plan.title}</h2>
          <p>
            {next === ctx.today
              ? "Your starting plan is ready. Warm up, log real sets, and finish when you’re done."
              : `${dayNames[weekday(next)]}, ${dateLabel(next)}. Today is for recovery, movement and good nutrition.`}
          </p>
          <Button disabled={busy} onClick={() => void prepare()}>
            Open suggested workout
            <ChevronRight size={16} />
          </Button>
          <span className="member-goal-tag">
            <Target size={15} />
            {goals[m.goal as keyof typeof goals]} ·{" "}
            {trainingPlanLabel(m.trainingPlan)}
          </span>
        </div>
        <div className="dashboard-hero-mark" aria-hidden="true">
          <img src="/assets/brand/mullaji-gym-mark.svg" alt="" />
        </div>
      </div>
      <MemberDashboardMetrics
        member={m}
        items={ctx.state.items}
        today={ctx.today}
        busy={ctx.busy}
        onWater={() =>
          void ctx
            .create("water", { date: ctx.today, amountMl: 250, notes: "" })
            .catch(e => setError(e.message))
        }
      />
      {!m.tipsDismissed && (
        <Card className="member-tips dashboard-tips">
          <div className="row between">
            <span className="eyebrow">
              <Info size={16} />
              YOUR CLUB IN FOUR STEPS
            </span>
            <button
              className="icon-button"
              aria-label="Dismiss club tips"
              onClick={() => {
                const { startedOn: _s, ...p } = m;
                void api("/member/profile", "PUT", {
                  ...p,
                  tipsDismissed: true,
                }).then(ctx.refresh);
              }}
            >
              <X size={17} />
            </button>
          </div>
          <details>
            <summary>How to use your club</summary>
            <ol>
              <li>
                <a href="#/gym">Train:</a> open the suggested session, log
                actual sets and finish.
              </li>
              <li>
                <a href="#/nutrition">Fuel:</a> save food and water to see what
                remains.
              </li>
              <li>
                <a href="#/attendance">Attend:</a> tap the club’s tag and
                confirm check-in/out.
              </li>
              <li>
                <a href="#/club">Club:</a> see membership, fees, monthly
                progress and rankings.
              </li>
            </ol>
            <p className="note">
              Mori floats beside you. Tap for guidance, drag or minimize him
              whenever you need space.
            </p>
          </details>
        </Card>
      )}
      <div className="two-columns">
        <Card>
          <h2>Membership & fees</h2>
          <p className="member-kpi-value">
            {c.membership
              ? `MG-${String(c.membership.id).padStart(3, "0")}`
              : "Awaiting club setup"}
          </p>
          <p className="muted">
            {c.membership
              ? c.membership.validUntil
                ? `Valid until ${dateLabel(c.membership.validUntil)}`
                : c.membership.active
                  ? "Active club membership"
                  : "Membership inactive"
              : "The club owner approves membership separately from your private fitness profile."}
          </p>
          <PageLink to="fees">
            {c.membership
              ? money(c.finance.outstanding) + " currently due"
              : "View membership"}
          </PageLink>
        </Card>
        <Card>
          <h2>Weekly body check-in</h2>
          <p className="member-kpi-value">
            {s.kg}
            <small>kg · BMI {s.bmi}</small>
          </p>
          <p className="muted">
            {s.checkInDue
              ? "Your check-in is due."
              : `Next check-in ${dateLabel(s.nextCheckIn)}`}
          </p>
          <PageLink to="progress">Save measurements & see your trend</PageLink>
        </Card>
      </div>
      <WeeklyPlan member={m} />
      <QuickSignInCard />
      <Card>
        <h2>Your reminders</h2>
        <p className="muted">
          Water and protein targets, training and weekly check-ins. Water
          reminders default to every two hours; protein is checked at 7 pm.
          Quiet hours and completed targets are respected.
        </p>
        <Button
          onClick={() =>
            void enableMemberReminders(ctx.state)
              .then(async message => {
                const { startedOn: _s, ...p } = m;
                await api("/member/profile", "PUT", { ...p, reminders: true });
                await ctx.refresh();
                ctx.notify(message);
              })
              .catch(e => setError(e.message))
          }
        >
          {m.reminders ? "Refresh device reminders" : "Enable reminders"}
        </Button>
        <Button
          secondary
          onClick={() =>
            void previewMemberAlert().catch(e => setError(e.message))
          }
        >
          Preview alert sound
        </Button>
        {Capacitor.isNativePlatform() && (
          <Button
            secondary
            onClick={() =>
              void testMemberPhoneAlerts()
                .then(ctx.notify)
                .catch(e => setError(e.message))
            }
          >
            Test water & protein phone alerts
          </Button>
        )}
        {m.reminders && (
          <Button
            secondary
            onClick={() => {
              const { startedOn: _s, ...p } = m;
              void api("/member/profile", "PUT", { ...p, reminders: false })
                .then(ctx.refresh)
                .then(() => ctx.notify("Member reminders are off."))
                .catch(e => setError(e.message));
            }}
          >
            Turn off reminders
          </Button>
        )}
      </Card>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  );
}
export function ClubHub() {
  const ctx = useApp(),
    c = ctx.state.club;
  if (c.role !== "member")
    return (
      <>
        <Heading title="Club account" subtitle="AUTHORISED STAFF SPACE" />
        <Card>
          <h2>{c.role === "admin" ? "Club owner" : "Front desk"}</h2>
          <PageLink to="manage">Open club desk</PageLink>
          <PageLink to="leaderboard">Monthly club leaderboard</PageLink>
          <Button secondary onClick={() => void ctx.logout()}>
            Sign out
          </Button>
        </Card>
      </>
    );
  return (
    <>
      <Heading
        title="Your club"
        subtitle="MEMBERSHIP. CONSISTENCY. PROGRESS."
      />
      <div className="club-shortcuts">
        {[
          [
            "attendance",
            "Attendance",
            "Tap the club tag to confirm arrival and departure",
            CalendarCheck,
          ],
          [
            "fees",
            "Membership & fees",
            "Your due amounts and recorded payment receipts",
            CreditCard,
          ],
          [
            "leaderboard",
            "Monthly leaderboard",
            "Club attendance, training and shared progress badges",
            Trophy,
          ],
          [
            "progress",
            "My body progress",
            "Private weekly measurements and BMI history",
            Target,
          ],
          [
            "member-profile",
            "My profile",
            "Goal, suggested split and personal targets",
            Shield,
          ],
        ].map(([route, title, text, Icon]) => {
          const Symbol = Icon as typeof Shield;
          return (
            <a
              className="card more-link"
              href={"#/" + route}
              key={String(route)}
            >
              <span className="tile-icon">
                <Symbol size={22} />
              </span>
              <div>
                <h2>{String(title)}</h2>
                <p className="muted">{String(text)}</p>
              </div>
              <ChevronRight size={18} />
            </a>
          );
        })}
      </div>
      {c.role !== "member" && (
        <Card>
          <PageLink to="manage">
            {c.role === "admin" ? "Owner club desk" : "Front desk attendance"}
          </PageLink>
        </Card>
      )}
      <Card>
        <h2>Club records</h2>
        <a className="button secondary" href={clubRecordsHref}>
          Open all existing club records
        </a>
      </Card>
      <Card>
        <h2>A private club space</h2>
        <p className="muted">
          Your nutrition and body measurements stay private. Choose whether to
          join the leaderboard and share a monthly body-progress badge in
          Profile.
        </p>
        <a href="/api/member-app/export" className="text-button" download>
          Export my saved records
        </a>
        <div className="actions">
          <Button secondary onClick={() => void ctx.logout()}>
            Sign out
          </Button>
        </div>
        <p className="note">
          Your existing Mullaji Gym account connects your club records and
          private fitness profile.
        </p>
      </Card>
    </>
  );
}
export function FeesPage() {
  const ctx = useApp(),
    { membership: m, finance: f } = ctx.state.club;
  const [receipt, setReceipt] = useState<Data | null>(null),
    [error, setError] = useState("");
  return (
    <>
      <Heading title="Membership & fees" subtitle="YOUR ACCOUNT, CLEARLY." />
      {!m ? (
        <Card>
          <h2>Membership is awaiting setup.</h2>
          <p className="muted">
            Ask the club owner to approve this app account. No fee or payment is
            invented.
          </p>
        </Card>
      ) : (
        <>
          <div className="member-kpis">
            <Card>
              <p className="eyebrow">CURRENTLY DUE</p>
              <p className="member-kpi-value">{money(f.outstanding)}</p>
            </Card>
            <Card>
              <p className="eyebrow">PAYMENTS RECORDED</p>
              <p className="member-kpi-value">{money(f.totalPaid)}</p>
            </Card>
            <Card>
              <p className="eyebrow">AVAILABLE CREDIT</p>
              <p className="member-kpi-value">{money(f.credit)}</p>
            </Card>
          </div>
          <Card>
            <h2>
              MG-{String(m.id).padStart(3, "0")} ·{" "}
              {m.active ? "Active" : "Inactive"}
            </h2>
            <p className="muted">
              Joined {dateLabel(m.joinedOn)} ·{" "}
              {m.validUntil
                ? "membership until " + dateLabel(m.validUntil)
                : "Membership status is managed by the club"}
            </p>
            <p className="note">
              INR ledger recorded by authorised club staff. This screen does not
              transfer money or verify a UPI transaction automatically.
            </p>
          </Card>
          <Card>
            <h2>Charges & dues</h2>
            {f.charges.length ? (
              f.charges.map((charge: Data) => (
                <div className="measurement-row" key={charge.id}>
                  <span>
                    <strong>{charge.title}</strong>
                    <small>{dateLabel(charge.dueOn)}</small>
                  </span>
                  <span>{money(charge.amount)}</span>
                  <span>{money(charge.remaining)} remaining</span>
                  <span className="badge">{charge.status}</span>
                </div>
              ))
            ) : (
              <p className="muted">No charges have been configured.</p>
            )}
          </Card>
          <Card>
            <h2>Payment history</h2>
            {f.payments.length ? (
              f.payments.map((p: Data) => (
                <div className="measurement-row" key={p.id}>
                  <span>
                    <strong>{money(p.amount)}</strong>
                    <small>
                      {p.method} · {new Date(p.paidAt).toLocaleDateString()}
                    </small>
                  </span>
                  <button
                    className="text-button"
                    onClick={() =>
                      void api("/club/receipt/" + p.id)
                        .then(setReceipt)
                        .catch(e => setError(e.message))
                    }
                  >
                    Receipt {p.receipt}
                  </button>
                </div>
              ))
            ) : (
              <p className="muted">No payments have been recorded.</p>
            )}
          </Card>
          {receipt && (
            <Card>
              <div className="row between">
                <h2>Receipt {receipt.receipt}</h2>
                <button
                  className="icon-button"
                  aria-label="Close receipt"
                  onClick={() => setReceipt(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <p>
                {receipt.name} · {money(receipt.amount)} · {receipt.method}
              </p>
              <p className="muted">
                {new Date(receipt.paidAt).toLocaleString()} ·{" "}
                {receipt.reference || "No external reference"}
              </p>
              {receipt.allocations.map((a: Data, n: number) => (
                <p key={n}>
                  {a.title} · {dateLabel(a.dueOn)} · {money(a.amount)}
                </p>
              ))}
            </Card>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
export function AttendancePage() {
  const ctx = useApp(),
    visits = ctx.state.club.visits;
  return (
    <>
      <Heading title="Your attendance" subtitle="A SMALL DAILY COMMITMENT." />
      <Card>
        <CalendarCheck size={25} />
        <h2>Tap the gym’s attendance tag.</h2>
        <p className="muted">
          The tag opens a confirmation for your signed-in account. Confirm Check
          In when you arrive and Check Out when you leave.
        </p>
        <p className="note">
          Only club tag confirmations and authorised desk entries appear here.
          Older self-reported personal records are retained separately and do
          not count toward the club leaderboard.
        </p>
        <PageLink to="club">Membership & club help</PageLink>
      </Card>
      <Card>
        <h2>Your visits</h2>
        {visits.length ? (
          visits.map((v: Data) => (
            <div className="measurement-row" key={v.id}>
              <span>
                <strong>{dateLabel(v.checkIn.slice(0, 10))}</strong>
                <small>
                  {v.source === "TAG_LINK" ? "Club tag" : "Front desk"}
                </small>
              </span>
              <span>In {istTime(v.checkIn)}</span>
              <span>
                {v.checkOut ? "Out " + istTime(v.checkOut) : "Checked in"}
              </span>
            </div>
          ))
        ) : (
          <p className="muted">No club visits recorded yet.</p>
        )}
      </Card>
    </>
  );
}
export function TagConfirmation({ tagKey }: { tagKey: string }) {
  const ctx = useApp();
  const [pending, setPending] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api("/club/nfc/prepare", "POST", { key: tagKey })
      .then(v => {
        if (active) setPending(v);
      })
      .catch(e => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [tagKey]);
  return (
    <>
      <Heading title="Club attendance" subtitle="ONE TAG. YOUR OWN ACCOUNT." />
      <Card>
        <CalendarCheck size={28} />
        <h2>
          {pending
            ? pending.action === "check-in"
              ? "Ready to check in?"
              : "Ready to check out?"
            : "Reviewing your attendance…"}
        </h2>
        <p className="muted">
          Signed in as {ctx.state.profile.displayName}. Opening a tag does not
          record attendance until you confirm.
        </p>
        {pending && (
          <>
            <p className="note">
              {pending.openVisit
                ? "Checked in at " + istTime(pending.openVisit.checkIn)
                : "No open visit. Confirm only when you arrive at the club."}
            </p>
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void api("/club/nfc/confirm", "POST", {
                  token: pending.token,
                  action: pending.action,
                })
                  .then(async () => {
                    sessionStorage.removeItem("club_nfc_intent");
                    await ctx.refresh();
                    ctx.notify("Club " + pending.action + " saved.");
                    location.hash = "#/attendance";
                  })
                  .catch(e => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              Confirm {pending.action === "check-in" ? "Check In" : "Check Out"}
            </Button>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <PageLink to="attendance">View attendance without confirming</PageLink>
      </Card>
    </>
  );
}
export function LeaderboardPage() {
  const ctx = useApp();
  const [month, setMonth] = useState(ctx.today.slice(0, 7)),
    [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [tab, setTab] = useState("attendance");
  useEffect(() => {
    setError("");
    void api("/club/leaderboard?month=" + month)
      .then(setData)
      .catch(e => setError(e.message));
  }, [month, ctx.state.member]);
  const rows = data?.rows
    ? [...data.rows].sort((a, b) =>
        tab === "training"
          ? b.trainingDays - a.trainingDays || a.memberNumber - b.memberNumber
          : 0
      )
    : [];
  return (
    <>
      <Heading title="The club, showing up." subtitle="MONTHLY LEADERBOARD" />
      <Card>
        <div className="form-grid">
          <label>
            <span>Month</span>
            <input
              type="month"
              max={ctx.today.slice(0, 7)}
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
          </label>
        </div>
        <div
          className="page-tabs"
          role="tablist"
          aria-label="Leaderboard categories"
        >
          {[
            ["attendance", "Attendance"],
            ["training", "Training"],
            ["body", "Body milestones"],
          ].map(([value, label]) => (
            <button
              role="tab"
              aria-selected={tab === value}
              key={value}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="muted">
          {tab === "body"
            ? "Shared monthly check-in badges. Lower BMI is not automatically better, and raw measurements stay private."
            : "One qualifying day counts once. Tag/desk attendance and explicitly completed workout days are counted separately."}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {rows.length
          ? rows.map((row, n) => (
              <div className="club-ranking" key={row.memberNumber}>
                <span>
                  {tab === "body" ? (
                    <Target size={20} />
                  ) : (
                    String(n + 1).padStart(2, "0")
                  )}
                </span>
                <div>
                  <strong>
                    {row.name}
                    {row.isYou ? " · You" : ""}
                  </strong>
                  <small>MG-{String(row.memberNumber).padStart(3, "0")}</small>
                </div>
                <strong>
                  {tab === "body"
                    ? row.bodyBadge?.label || "Body progress private"
                    : tab === "training"
                      ? row.trainingDays + " training days"
                      : row.attendanceDays + " attendance days"}
                </strong>
              </div>
            ))
          : !error && (
              <p className="muted">
                No members have opted in for this view yet.
              </p>
            )}
        <PageLink to="member-profile">Manage my leaderboard sharing</PageLink>
      </Card>
    </>
  );
}
export function ClubProfile() {
  const ctx = useApp(),
    m = ctx.state.member!;
  const [values, setValues] = useState<Data>({
      proteinGrams: m.proteinGrams || "",
      calories: m.calories || "",
      waterMl: m.waterMl || "",
      leaderboardOptIn: !!m.leaderboardOptIn,
      bodyBadgeOptIn: !!m.bodyBadgeOptIn,
    }),
    [error, setError] = useState("");
  return (
    <>
      <ClubSetup />
      <Card>
        <h2>Personal targets & sharing</h2>
        <form
          onSubmit={e => {
            e.preventDefault();
            const { startedOn: _s, ...p } = m;
            void api("/member/profile", "PUT", {
              ...p,
              ...values,
              proteinGrams: values.proteinGrams || null,
              calories: values.calories || null,
              waterMl: values.waterMl || null,
            })
              .then(ctx.refresh)
              .then(() =>
                ctx.notify(
                  "Your personal targets and sharing preferences are saved."
                )
              )
              .catch(e => setError(e.message));
          }}
        >
          <div className="form-grid">
            {[
              ["proteinGrams", "Protein target (g)", 30, 300],
              ["calories", "Calorie target (kcal)", 1200, 6000],
              ["waterMl", "Drinks target (mL)", 1000, 6000],
            ].map(([key, label, min, max]) => (
              <label key={String(key)}>
                <span>{label}</span>
                <input
                  type="number"
                  min={Number(min)}
                  max={Number(max)}
                  value={values[String(key)]}
                  placeholder="Use suggestion"
                  onChange={e =>
                    setValues({
                      ...values,
                      [key]: e.target.value ? Number(e.target.value) : "",
                    })
                  }
                />
              </label>
            ))}
          </div>
          <label className="check-label">
            <input
              type="checkbox"
              checked={values.leaderboardOptIn}
              onChange={e =>
                setValues({
                  ...values,
                  leaderboardOptIn: e.target.checked,
                  bodyBadgeOptIn: e.target.checked && values.bodyBadgeOptIn,
                })
              }
            />
            <span>Show my name and consistency on the club leaderboard</span>
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              disabled={!values.leaderboardOptIn}
              checked={values.bodyBadgeOptIn}
              onChange={e =>
                setValues({ ...values, bodyBadgeOptIn: e.target.checked })
              }
            />
            <span>
              Also share a monthly body-progress badge, without weight/BMI
              values
            </span>
          </label>
          <button className="button">Save targets & sharing</button>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
      </Card>
    </>
  );
}
export function ClubDesk() {
  const ctx = useApp();
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [selected, setSelected] = useState(""),
    [paymentKey, setPaymentKey] = useState(() => crypto.randomUUID()),
    [busy, setBusy] = useState(false);
  const refresh = () => api("/club/admin").then(setData);
  useEffect(() => {
    void refresh().catch(e => setError(e.message));
  }, []);
  const run = async (path: string, body: Data) => {
    if (busy) return false;
    setBusy(true);
    try {
      setError("");
      await api(path, "POST", body);
      await refresh();
      await ctx.refresh();
      ctx.notify("Club record saved.");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <Card>
        <p role="status">{error || "Opening the club desk…"}</p>
      </Card>
    );
  return (
    <>
      <Heading
        title={data.role === "admin" ? "Club owner desk" : "Front desk"}
        subtitle="AUTHORISED CLUB OPERATIONS"
      />
      {data.role === "admin" && (
        <>
          <Card>
            <h2>Approve or update membership</h2>
            <form
              onSubmit={e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run("/club/admin/member", {
                  username: f.get("username"),
                  joinedOn: f.get("joinedOn"),
                  validUntil: f.get("validUntil"),
                  firstDueOn: f.get("firstDueOn"),
                  joiningFee: Math.round(Number(f.get("joiningFee")) * 100),
                  monthlyFee: Math.round(Number(f.get("monthlyFee")) * 100),
                  active: f.get("active") === "on",
                });
              }}
            >
              <div className="form-grid">
                {[
                  ["username", "Registered username", "text", ""],
                  ["joinedOn", "Joining date", "date", ctx.today],
                  ["validUntil", "Valid until", "date", addDays(ctx.today, 90)],
                  ["firstDueOn", "Monthly due-date anchor", "date", ctx.today],
                  ["joiningFee", "Joining fee (₹)", "number", "0"],
                  ["monthlyFee", "Monthly fee (₹)", "number", ""],
                ].map(([name, label, type, value]) => (
                  <label key={name}>
                    <span>{label}</span>
                    <input
                      name={name}
                      type={type}
                      defaultValue={value}
                      required
                      min={type === "number" ? 0 : undefined}
                      step={type === "number" ? ".01" : undefined}
                    />
                  </label>
                ))}
              </div>
              <label className="check-label">
                <input name="active" type="checkbox" defaultChecked />
                <span>Membership active</span>
              </label>
              <button className="button" disabled={busy}>
                Save membership
              </button>
              <p className="note">
                Uses an existing account in this app. Joining charges and
                generated monthly dues are immutable snapshots; retrying dues
                does not duplicate them.
              </p>
            </form>
          </Card>
          <Card>
            <h2>Club attendance tag</h2>
            <p className="muted">
              Write one of these URLs to an NDEF URI tag. The web URL needs the
              real HTTPS club host for ordinary phone use; localhost is only a
              local test.
            </p>
            {data.tag ? (
              <>
                <label>
                  <span>Web attendance URL</span>
                  <input readOnly value={data.tag.webUrl} />
                </label>
                <label>
                  <span>Native app attendance URI</span>
                  <input readOnly value={data.tag.nativeUrl} />
                </label>
                <a className="button secondary" href={data.tag.webUrl}>
                  Preview tag confirmation
                </a>
              </>
            ) : (
              <p className="muted">No tag configured.</p>
            )}
            <div className="actions">
              <Button
                onClick={() => void run("/club/admin/tag", { rotate: false })}
              >
                Create / show tag
              </Button>
              {data.tag && (
                <Button
                  secondary
                  onClick={() => {
                    if (
                      confirm(
                        "Replace the tag URL? Existing tags must be rewritten."
                      )
                    )
                      void run("/club/admin/tag", { rotate: true });
                  }}
                >
                  Rotate tag link
                </Button>
              )}
            </div>
            <p className="note">
              Shared tag URLs can be copied. They confirm the signed-in account
              and visit state; they are not tamper-proof location evidence.
            </p>
          </Card>
        </>
      )}
      <Card>
        <h2>Members & visits</h2>
        {data.members.length ? (
          data.members.map((m: Data) => (
            <div className="club-desk-member" key={m.owner}>
              <div>
                <h3>
                  {m.name} · MG-{String(m.number).padStart(3, "0")}
                </h3>
                <p className="muted">
                  {m.username} · {m.active ? "Active" : "Inactive"} ·{" "}
                  {m.openVisit ? "Currently checked in" : "Not checked in"}
                </p>
                {data.role === "admin" && (
                  <p>
                    {money(m.finance.outstanding)} due ·{" "}
                    {money(m.finance.credit)} credit
                  </p>
                )}
              </div>
              <div className="actions">
                <Button
                  secondary
                  onClick={() =>
                    void run("/club/desk/attendance", {
                      owner: m.owner,
                      action: m.openVisit ? "check-out" : "check-in",
                    })
                  }
                >
                  {m.openVisit ? "Desk Check Out" : "Desk Check In"}
                </Button>
                {data.role === "admin" && (
                  <>
                    <Button
                      secondary
                      onClick={() => {
                        setPaymentKey(crypto.randomUUID());
                        setSelected(m.owner);
                      }}
                    >
                      Record payment
                    </Button>
                    <Button
                      secondary
                      onClick={() =>
                        void run("/club/admin/dues", {
                          owner: m.owner,
                          through: ctx.today,
                        })
                      }
                    >
                      Generate due fees
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))
        ) : (
          <p className="muted">No club memberships have been approved.</p>
        )}
      </Card>
      {selected && (
        <Card>
          <h2>Record a received payment</h2>
          <form
            onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run("/club/admin/payment", {
                owner: selected,
                amount: Math.round(Number(f.get("amount")) * 100),
                method: f.get("method"),
                reference: f.get("reference"),
                idempotencyKey: paymentKey,
              }).then(ok => {
                if (ok) setSelected("");
              });
            }}
          >
            <div className="form-grid">
              <label>
                <span>Amount received (₹)</span>
                <input
                  name="amount"
                  type="number"
                  min=".01"
                  step=".01"
                  required
                />
              </label>
              <label>
                <span>Payment method</span>
                <select name="method" aria-label="Payment method">
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK">Bank</option>
                </select>
              </label>
              <label>
                <span>External reference (optional)</span>
                <input name="reference" maxLength={120} />
              </label>
            </div>
            <p className="note">
              This records money already received; it does not initiate a
              transfer. Credit is allocated to oldest charges first.
            </p>
            <button className="button" disabled={busy}>
              Save payment & receipt
            </button>
            <Button secondary onClick={() => setSelected("")}>
              Cancel
            </Button>
          </form>
        </Card>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
