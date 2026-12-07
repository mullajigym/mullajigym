import { useState, type KeyboardEvent } from "react";
import { Plus, UserRound } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, money, visitMinutes, weekStart } from "@shared/gym";
import { useGymAccount } from "./Auth";
import {
  ErrorBox,
  initials,
  Intro,
  Loading,
  MonthPicker,
  monthLabel,
  type Profile,
  Stat,
  Status,
} from "./common";
import { MemberFees, RecordPayment } from "./Fees";
import { VisitHistory } from "./Attendance";
import { Progress, Workouts } from "./Progress";
import { PasswordForm } from "./Settings";
import { MemberManagementActions, MemberTestEntries } from "./MemberManagement";
import { WorkoutProgressReport } from "./WorkoutProgressReport";
import { pendingFeeWhatsApp } from "@shared/member-contact";

export function WeeklyReport({ profile }: { profile: Profile }) {
  const [anchor, setAnchor] = useState(istDay());
  const start = weekStart(anchor);
  const endDate = new Date(`${start}T12:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  const end = endDate.toISOString().slice(0, 10);
  const visits = profile.visits.filter(
    v => istDay(v.checkIn) >= start && istDay(v.checkIn) <= end
  );
  const workouts = profile.workouts.filter(
    w => w.performedOn >= start && w.performedOn <= end
  );
  const weighIn = profile.weights.find(w => w.weekStart === start);
  const minutes = visits.reduce(
    (sum, v) => sum + (v.checkOut ? visitMinutes(v.checkIn, v.checkOut) : 0),
    0
  );
  return (
    <>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Weekly report</h2>
            <p>
              {dateLabel(start)} – {dateLabel(end)} · IST
            </p>
          </div>
          <label className="gx-field gx-inline-field">
            Choose a date in the week
            <input
              type="date"
              max={istDay()}
              value={anchor}
              onChange={event =>
                event.target.value && setAnchor(event.target.value)
              }
            />
          </label>
        </div>
        <div className="gx-stats gx-stats-inset">
          <Stat
            label="Days attended"
            value={new Set(visits.map(v => istDay(v.checkIn))).size}
            accent
          />
          <Stat
            label="Completed workout time"
            value={`${Math.floor(minutes / 60)}h ${minutes % 60}m`}
          />
          <Stat
            label="Exercise entries"
            value={workouts.length}
            detail={`${workouts.reduce((sum, w) => sum + w.sets, 0)} total sets`}
          />
          <Stat
            label="Weekly weight"
            value={weighIn ? `${Number(weighIn.kg)} kg` : "—"}
            detail={
              weighIn ? dateLabel(weighIn.measuredOn) : "No weigh-in logged"
            }
          />
        </div>
        <p className="gx-note">
          Reports are calculated from saved visits and workout entries. Open
          visits are excluded from completed workout time.
        </p>
      </section>
    </>
  );
}
function Summary({
  profile,
  month,
  navigate,
}: {
  profile: Profile;
  month: string;
  navigate: (tab: string) => void;
}) {
  const visits = profile.visits.filter(v =>
    istDay(v.checkIn).startsWith(month)
  );
  const workouts = profile.workouts.filter(w =>
    w.performedOn.startsWith(month)
  );
  const latest = profile.weights[profile.weights.length - 1];
  return (
    <>
      <div className="gx-member-hero">
        <div>
          <span className="gx-tag">
            {profile.person.active
              ? "MEMBERSHIP ACTIVE"
              : "MEMBERSHIP INACTIVE"}
          </span>
          <h2>
            Keep showing up.
            <br />
            The progress follows.
          </h2>
          <p>Your attendance, fees, and personal records in one place.</p>
        </div>
        <UserRound size={72} />
      </div>
      <div className="gx-stats">
        <Stat
          label="Days attended"
          value={new Set(visits.map(v => istDay(v.checkIn))).size}
          detail={monthLabel(month)}
          accent
        />
        <Stat
          label="Outstanding fees"
          value={money(profile.fees.outstanding)}
          detail={`${profile.fees.status} · Next monthly due ${dateLabel(profile.fees.nextMonthlyDueOn)}`}
        />
        <Stat
          label="Workout entries"
          value={workouts.length}
          detail={monthLabel(month)}
        />
        <Stat
          label="Latest body weight"
          value={latest ? `${Number(latest.kg)} kg` : "—"}
          detail={
            latest ? dateLabel(latest.measuredOn) : "Optional weekly tracking"
          }
        />
      </div>
      <div className="gx-shortcuts">
        {[
          {
            tab: "Attendance",
            title: "My visits",
            text: "Check-in, checkout and time spent",
          },
          {
            tab: "Fees",
            title: "Fees & receipts",
            text: "See exactly what is paid and due",
          },
          {
            tab: "Workouts",
            title: "Workouts & PRs",
            text: "Record your next personal best",
          },
          {
            tab: "Progress",
            title: "Weight progress",
            text: "A dated view of weekly readings",
          },
        ].map(item => (
          <button key={item.tab} onClick={() => navigate(item.tab)}>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </button>
        ))}
      </div>
      <WeeklyReport profile={profile} />
    </>
  );
}
export function ProfileContent({
  profile,
  view,
  month,
  memberId,
  navigate,
}: {
  profile: Profile;
  view: string;
  month: string;
  memberId?: number;
  navigate: (view: string) => void;
}) {
  if (view === "Attendance")
    return <VisitHistory visits={profile.visits} month={month} />;
  if (view === "Fees") return <MemberFees profile={profile} />;
  if (view === "Progress")
    return <Progress profile={profile} month={month} memberId={memberId} />;
  if (view === "Workouts")
    return <Workouts profile={profile} month={month} memberId={memberId} />;
  if (view === "Reports") return <WeeklyReport profile={profile} />;
  if (view === "Profile")
    return (
      <>
        <section className="gx-panel gx-profile-details">
          <h2>My membership</h2>
          <dl>
            <dt>Member name</dt>
            <dd>{profile.person.name}</dd>
            <dt>Phone</dt>
            <dd>{profile.person.phone}</dd>
            <dt>Joining date</dt>
            <dd>{dateLabel(profile.person.joinedOn)}</dd>
            <dt>First monthly due date</dt>
            <dd>{dateLabel(profile.fees.firstMonthlyDueOn)}</dd>
            <dt>Next monthly due date</dt>
            <dd>{dateLabel(profile.fees.nextMonthlyDueOn)}</dd>
            <dt>Membership</dt>
            <dd>
              <Status value={profile.person.active ? "Active" : "Inactive"} />
            </dd>
          </dl>
        </section>
        <PasswordForm />
      </>
    );
  return <Summary profile={profile} month={month} navigate={navigate} />;
}
export function MemberProfile({
  memberId,
  onBack,
}: {
  memberId: number;
  onBack: () => void;
}) {
  const data = trpc.gym.profile.useQuery({ memberId });
  const [view, setView] = useState("Overview");
  const [month, setMonth] = useState(istDay().slice(0, 7));
  const [payment, setPayment] = useState(false);
  if (data.isLoading) return <Loading />;
  if (data.error) return <ErrorBox message={data.error.message} />;
  const profile = data.data!;
  return (
    <>
      <button className="gx-link gx-back" onClick={onBack}>
        Back to members
      </button>
      <Intro
        eyebrow={`MEMBER GF-${String(profile.person.id).padStart(4, "0")}`}
        title={profile.person.name}
        description={`${profile.person.phone} · Joined ${dateLabel(profile.person.joinedOn)}`}
      >
        <MonthPicker value={month} onChange={setMonth} />
        <button className="gx-btn" onClick={() => setPayment(true)}>
          <Plus size={17} />
          Record payment
        </button>
      </Intro>
      <div className="gx-member-meta">
        <span className="gx-avatar">{initials(profile.person.name)}</span>
        <Status value={profile.person.active ? "Active" : "Inactive"} />
        <span>Administrator access · All member records</span>
      </div>
      <MemberManagementActions memberId={memberId} onDeleted={onBack} />
      {pendingFeeWhatsApp(
        profile.person.name,
        profile.person.phone,
        profile.fees.outstanding
      ) && (
        <a
          className="gx-btn gx-btn-light"
          href={
            pendingFeeWhatsApp(
              profile.person.name,
              profile.person.phone,
              profile.fees.outstanding
            )!
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          WhatsApp pending-fee reminder · {money(profile.fees.outstanding)}
        </a>
      )}
      <div className="gx-tabs">
        {[
          "Overview",
          "Attendance",
          "Fees",
          "Progress",
          "Workouts",
          "Reports",
          "Manage test entries",
        ].map(tab => (
          <button
            key={tab}
            className={view === tab ? "is-active" : ""}
            onClick={() => setView(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      {view === "Manage test entries" ? (
        <MemberTestEntries memberId={memberId} />
      ) : (
        <ProfileContent
          profile={profile}
          view={view}
          month={month}
          memberId={memberId}
          navigate={setView}
        />
      )}
      {payment && (
        <RecordPayment memberId={memberId} onClose={() => setPayment(false)} />
      )}
    </>
  );
}
export function MemberPortal({
  view,
  month,
  setMonth,
  navigate,
}: {
  view: string;
  month: string;
  setMonth: (value: string) => void;
  navigate: (label: string) => void;
}) {
  const { account } = useGymAccount();
  const data = trpc.gym.profile.useQuery({});
  if (data.isLoading) return <Loading />;
  if (data.error) return <ErrorBox message={data.error.message} />;
  const title =
    view === "Overview"
      ? `Good to see you, ${account.name.split(" ")[0]}`
      : `My ${view.toLowerCase()}`;
  const label = (tab: string) =>
    ({
      Attendance: "My attendance",
      Fees: "My fees",
      Progress: "My progress",
      Workouts: "My workouts",
      Reports: "Weekly reports",
      Profile: "My profile",
      Overview: "My dashboard",
    })[tab] || "My dashboard";
  return (
    <>
      <Intro
        eyebrow="YOUR PERSONAL SPACE"
        title={title}
        description={
          view === "Progress"
            ? "Your private workout report and weekly body-weight readings, calculated from your saved records."
            : "Your fees and body-weight records stay private. Exercise workouts and PRs are shared on the gym leaderboard."
        }
      >
        {view !== "Progress" && (
          <MonthPicker value={month} onChange={setMonth} />
        )}
        {view === "Workouts" && (
          <button
            type="button"
            className="gx-btn gx-btn-light"
            onClick={() => navigate("My progress")}
          >
            View My Progress
          </button>
        )}
      </Intro>
      {view === "Progress" ? (
        <MemberProgressArea
          profile={data.data!}
          month={month}
          setMonth={setMonth}
        />
      ) : (
        <ProfileContent
          profile={data.data!}
          view={view}
          month={month}
          navigate={tab => navigate(label(tab))}
        />
      )}
    </>
  );
}
function MemberProgressArea({
  profile,
  month,
  setMonth,
}: {
  profile: Profile;
  month: string;
  setMonth: (value: string) => void;
}) {
  const [tab, setTab] = useState<"workouts" | "body-weight">("workouts");
  const tabKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? "workouts"
        : event.key === "End"
          ? "body-weight"
          : tab === "workouts"
            ? "body-weight"
            : "workouts";
    setTab(next);
    document
      .getElementById(
        next === "workouts" ? "gp-workouts-tab" : "gp-body-weight-tab"
      )
      ?.focus();
  };
  return (
    <>
      <div
        className="gx-tabs gp-area-tabs"
        role="tablist"
        aria-label="My Progress views"
      >
        <button
          type="button"
          role="tab"
          id="gp-workouts-tab"
          aria-controls="gp-workouts-panel"
          aria-selected={tab === "workouts"}
          tabIndex={tab === "workouts" ? 0 : -1}
          onKeyDown={tabKeys}
          className={tab === "workouts" ? "is-active" : ""}
          onClick={() => setTab("workouts")}
        >
          Workout progress
        </button>
        <button
          type="button"
          role="tab"
          id="gp-body-weight-tab"
          aria-controls="gp-body-weight-panel"
          aria-selected={tab === "body-weight"}
          tabIndex={tab === "body-weight" ? 0 : -1}
          onKeyDown={tabKeys}
          className={tab === "body-weight" ? "is-active" : ""}
          onClick={() => setTab("body-weight")}
        >
          Body weight
        </button>
      </div>
      {tab === "workouts" ? (
        <section
          role="tabpanel"
          id="gp-workouts-panel"
          aria-labelledby="gp-workouts-tab"
        >
          <WorkoutProgressReport />
        </section>
      ) : (
        <section
          role="tabpanel"
          id="gp-body-weight-panel"
          aria-labelledby="gp-body-weight-tab"
        >
          <div className="gp-weight-month">
            <MonthPicker value={month} onChange={setMonth} />
          </div>
          <Progress profile={profile} month={month} />
        </section>
      )}
    </>
  );
}
export function MemberSelector({
  view,
  month,
  setMonth,
}: {
  view: string;
  month: string;
  setMonth: (value: string) => void;
}) {
  const members = trpc.gym.members.useQuery();
  const [selected, setSelected] = useState(0);
  const id = selected || members.data?.[0]?.id;
  const data = trpc.gym.profile.useQuery({ memberId: id }, { enabled: !!id });
  const [tab, setTab] = useState(view);
  const effectiveView = view === "Reports" ? "Reports" : tab;
  return (
    <>
      <Intro
        eyebrow="ADMINISTRATOR ACCESS"
        title={view === "Reports" ? "Member reports" : "Training & progress"}
        description="View every member’s personal progress and exercise records."
      >
        <MonthPicker value={month} onChange={setMonth} />
      </Intro>
      <div className="gx-panel gx-member-picker">
        <label className="gx-field">
          Member
          <select
            value={id || ""}
            onChange={event => setSelected(Number(event.target.value))}
          >
            <option value="" disabled>
              Choose a member
            </option>
            {members.data?.map(person => (
              <option value={person.id} key={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        {view !== "Reports" && (
          <div className="gx-tabs">
            {["Workouts", "Progress"].map(item => (
              <button
                className={effectiveView === item ? "is-active" : ""}
                key={item}
                onClick={() => setTab(item)}
              >
                {item === "Workouts" ? "Workouts & PRs" : "Weight progress"}
              </button>
            ))}
          </div>
        )}
      </div>
      {members.error || data.error ? (
        <ErrorBox message={(members.error || data.error)!.message} />
      ) : members.isLoading || data.isLoading ? (
        <Loading />
      ) : data.data ? (
        <ProfileContent
          profile={data.data}
          view={effectiveView}
          month={month}
          memberId={id}
          navigate={setTab}
        />
      ) : (
        <p className="gx-note">
          Add your first member to view personal records.
        </p>
      )}
    </>
  );
}
