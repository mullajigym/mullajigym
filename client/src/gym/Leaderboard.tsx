import { useRef, useState } from "react";
import { Dumbbell, Search, Trophy } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { dateLabel } from "@shared/gym";
import { useGymAccount } from "./Auth";
import {
  Empty,
  ErrorBox,
  initials,
  Intro,
  Loading,
  MonthPicker,
  monthLabel,
  type Outputs,
} from "./common";
import "./community.css";

type LeaderboardView = "attendance" | "training";
type CommunityMember = Outputs["communityTraining"]["members"][number];

export function Leaderboard({
  month,
  setMonth,
}: {
  month: string;
  setMonth: (month: string) => void;
}) {
  const [view, setView] = useState<LeaderboardView>("attendance");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const attendance = trpc.gym.leaderboard.useQuery({ month });
  const training = trpc.gym.communityTraining.useQuery(
    { month },
    { enabled: view === "training" }
  );
  const { account } = useGymAccount();
  const rows = attendance.data?.rows || [];
  const tabs: { value: LeaderboardView; label: string }[] = [
    { value: "attendance", label: "Attendance" },
    { value: "training", label: "Workouts & PRs" },
  ];

  return (
    <>
      <Intro
        eyebrow="YOUR GYM COMMUNITY"
        title="Gym leaderboard"
        description="Attendance consistency, shared workouts, and personal records."
      >
        <MonthPicker value={month} onChange={setMonth} />
      </Intro>
      <div
        className="gx-tabs gc-view-tabs"
        role="tablist"
        aria-label="Leaderboard views"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.value}
            id={`gc-tab-${tab.value}`}
            ref={element => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={view === tab.value}
            aria-controls={`gc-panel-${tab.value}`}
            tabIndex={view === tab.value ? 0 : -1}
            className={view === tab.value ? "is-active" : ""}
            onClick={() => setView(tab.value)}
            onKeyDown={event => {
              let nextIndex: number | undefined;
              if (event.key === "ArrowRight" || event.key === "ArrowLeft")
                nextIndex = 1 - index;
              if (event.key === "Home") nextIndex = 0;
              if (event.key === "End") nextIndex = tabs.length - 1;
              if (nextIndex === undefined) return;
              event.preventDefault();
              setView(tabs[nextIndex].value);
              tabRefs.current[nextIndex]?.focus();
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {view === "attendance" ? (
        <section
          id="gc-panel-attendance"
          role="tabpanel"
          aria-labelledby="gc-tab-attendance"
        >
          <section className="gx-leader-hero">
            <div className="gx-trophy">
              <Trophy size={40} />
            </div>
            <div>
              <span className="gx-eyebrow">
                {monthLabel(month).toUpperCase()}
              </span>
              <h2>Consistency is a team sport.</h2>
              <p>
                Every attended day counts once. Come back for another
                workout—your score stays fair.
              </p>
            </div>
          </section>
          {attendance.isLoading ? (
            <Loading />
          ) : attendance.error ? (
            <ErrorBox message={attendance.error.message} />
          ) : (
            <section className="gx-panel">
              <div className="gx-panel-heading">
                <div>
                  <h2>Attendance rankings</h2>
                  <p>
                    Ranked by attendance percentage, then days attended. Equal
                    scores share a rank.
                  </p>
                </div>
                <span className="gx-tag">{rows.length} ACTIVE MEMBERS</span>
              </div>
              <div
                className="gx-table-wrap"
                role="region"
                aria-label="Attendance rankings; scroll horizontally for all columns"
                tabIndex={0}
              >
                <table className="gx-table gx-leader-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Member</th>
                      <th>Days attended</th>
                      <th>Eligible days</th>
                      <th>Consistency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => (
                      <tr
                        key={row.memberId}
                        className={
                          row.memberId === account.memberId ? "gx-your-row" : ""
                        }
                      >
                        <td>
                          <span
                            className={`gx-rank ${row.rank <= 3 ? "gx-rank-top" : ""}`}
                          >
                            {row.rank === 1 ? (
                              <Trophy size={21} />
                            ) : (
                              `#${row.rank}`
                            )}
                          </span>
                        </td>
                        <td>
                          <div className="gx-person">
                            <span className="gx-avatar">
                              {initials(row.name)}
                            </span>
                            <span>
                              <b>{row.name}</b>
                              <small>
                                {row.memberId === account.memberId
                                  ? "You · "
                                  : ""}
                                {row.days} of {row.eligible} days
                              </small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <b>{row.days}</b>
                        </td>
                        <td>{row.eligible}</td>
                        <td>
                          <div className="gx-consistency">
                            <span>
                              <i style={{ width: `${row.percentage}%` }} />
                            </span>
                            <b>{row.percentage}%</b>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && (
                <Empty>No eligible attendance records for this month.</Empty>
              )}
            </section>
          )}
          <p className="gx-note">
            Only scheduled gym-open days from a member’s joining date through
            today are eligible. Multiple visits count as one day. Exercise logs
            and PRs are shared in the Workouts & PRs tab.
          </p>
        </section>
      ) : (
        <section
          id="gc-panel-training"
          role="tabpanel"
          aria-labelledby="gc-tab-training"
        >
          <section className="gx-leader-hero">
            <div className="gx-trophy">
              <Dumbbell size={40} />
            </div>
            <div>
              <span className="gx-eyebrow">SHARED TRAINING RECORDS</span>
              <h2>Workouts & personal records.</h2>
              <p>
                Browse everyone’s exercise logs for {monthLabel(month)} and
                their all-time PRs.
              </p>
            </div>
          </section>
          {training.isLoading ? (
            <Loading />
          ) : training.error ? (
            <ErrorBox message={training.error.message} />
          ) : (
            <CommunityTraining
              members={training.data?.members || []}
              ownMemberId={account.memberId}
              month={month}
            />
          )}
          <p className="gx-note">
            Exercise logs and PRs are visible to all signed-in gym accounts.
            Body-weight weigh-ins, fees, contact information, and private
            workout notes remain private.
          </p>
        </section>
      )}
    </>
  );
}

function CommunityTraining({
  members,
  ownMemberId,
  month,
}: {
  members: CommunityMember[];
  ownMemberId: number | null;
  month: string;
}) {
  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState("all");
  const visible = members.filter(
    member =>
      (selectedMember === "all" ||
        member.memberId === Number(selectedMember)) &&
      member.name.toLowerCase().includes(search.trim().toLowerCase())
  );
  return (
    <>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Community training</h2>
            <p>
              PRs show the heaviest weight lifted, then the most reps at that
              weight.
            </p>
          </div>
          <span className="gx-tag">
            {visible.length} OF {members.length} MEMBERS
          </span>
        </div>
        <div className="gc-filters">
          <label className="gx-search">
            <Search size={18} />
            <input
              aria-label="Search community members"
              placeholder="Search member name"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </label>
          <label className="gx-field gc-member-filter">
            Member
            <select
              aria-label="Filter community member"
              value={selectedMember}
              onChange={event => setSelectedMember(event.target.value)}
            >
              <option value="all">All members</option>
              {members.map(member => (
                <option key={member.memberId} value={member.memberId}>
                  {member.name}
                  {member.memberId === ownMemberId ? " · You" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!visible.length && (
          <Empty>
            {members.length
              ? "No members match these filters."
              : "No members have joined yet."}
          </Empty>
        )}
      </section>
      <div className="gc-member-list">
        {visible.map(member => (
          <section className="gx-panel gc-member-card" key={member.memberId}>
            <div className="gx-panel-heading">
              <div className="gc-person">
                <span className="gx-avatar">{initials(member.name)}</span>
                <div>
                  <h2>{member.name}</h2>
                  <p>
                    {member.memberId === ownMemberId
                      ? "Your shared training records"
                      : "Shared training records"}
                  </p>
                </div>
              </div>
              <span className="gx-tag">
                {member.prs.length} PERSONAL RECORD
                {member.prs.length === 1 ? "" : "S"}
              </span>
            </div>
            <div className="gc-pr-section">
              <h3>All-time PRs</h3>
              {member.prs.length ? (
                <div className="gc-pr-grid">
                  {member.prs.map(pr => (
                    <div className="gc-pr-card" key={pr.exercise}>
                      <span className="gc-pr-exercise">
                        <Trophy size={16} />
                        {pr.exercise}
                      </span>
                      <strong>
                        {pr.weightKg === 0
                          ? "Body weight"
                          : `${pr.weightKg} kg`}
                        <small> × {pr.reps} reps</small>
                      </strong>
                      <span className="gc-pr-date">
                        {dateLabel(pr.performedOn)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="gc-empty-inline">No exercise records yet.</p>
              )}
            </div>
            <details
              className="gc-workout-details"
              open={selectedMember !== "all"}
            >
              <summary>
                <span>Workout log · {monthLabel(month)}</span>
                <span>
                  {member.workouts.length}{" "}
                  {member.workouts.length === 1 ? "entry" : "entries"}
                </span>
              </summary>
              <div className="gc-workout-list">
                {member.workouts.length ? (
                  member.workouts.map(workout => (
                    <article className="gc-workout" key={workout.id}>
                      <div className="gc-workout-exercise">
                        <span>Exercise</span>
                        <strong>{workout.exercise}</strong>
                        <small>{dateLabel(workout.performedOn)}</small>
                      </div>
                      <div>
                        <span>Sets</span>
                        <strong>{workout.sets}</strong>
                      </div>
                      <div>
                        <span>Reps per set</span>
                        <strong>{workout.reps}</strong>
                      </div>
                      <div>
                        <span>Weight lifted</span>
                        <strong>
                          {Number(workout.weightKg) === 0
                            ? "Body weight"
                            : `${Number(workout.weightKg)} kg`}
                        </strong>
                      </div>
                    </article>
                  ))
                ) : (
                  <Empty>No workouts logged in {monthLabel(month)}.</Empty>
                )}
              </div>
            </details>
          </section>
        ))}
      </div>
    </>
  );
}
