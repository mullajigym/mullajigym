import { Activity, Plus, Trophy, Users } from "lucide-react";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { istDay, istTime, money } from "@shared/gym";
import { useGymAccount } from "./Auth";
import {
  Empty,
  ErrorBox,
  initials,
  Intro,
  Loading,
  MonthPicker,
  monthLabel,
  Stat,
  Status,
} from "./common";
import { AddMember } from "./Members";
import { RecordPayment } from "./Fees";

export function Dashboard({
  month,
  setMonth,
  navigate,
}: {
  month: string;
  setMonth: (value: string) => void;
  navigate: (label: string) => void;
}) {
  const { account } = useGymAccount();
  const members = trpc.gym.members.useQuery();
  const payments = trpc.gym.payments.useQuery();
  const visits = trpc.gym.attendance.useQuery({ month });
  const rankings = trpc.gym.leaderboard.useQuery({ month });
  const settings = trpc.gym.settings.useQuery();
  const [adding, setAdding] = useState(false);
  const [recording, setRecording] = useState(false);
  if (members.isLoading || payments.isLoading || visits.isLoading)
    return <Loading />;
  if (members.error || payments.error || visits.error)
    return (
      <ErrorBox
        message={(members.error || payments.error || visits.error)!.message}
      />
    );
  const people = members.data || [],
    open = visits.data?.filter(v => !v.checkOut) || [];
  const collected =
    payments.data
      ?.filter(p => istDay(p.paidAt).startsWith(month))
      .reduce((sum, p) => sum + p.amount, 0) || 0;
  const outstanding = people.reduce((sum, p) => sum + p.outstanding, 0);
  return (
    <>
      <Intro
        eyebrow="YOUR GYM, AT A GLANCE"
        title={`Welcome, ${account.name.split(" ")[0]}`}
        description="A clear picture of your members, the gym floor, and what’s due."
      >
        <MonthPicker value={month} onChange={setMonth} />
      </Intro>
      {(settings.data?.joiningFee === null ||
        settings.data?.monthlyFee === null) && (
        <div className="gx-setup-note">
          <div>
            <b>Your membership prices are waiting for you.</b>
            <p>
              Set joining and monthly fees when you’re ready, then add your
              first member to get started.
            </p>
          </div>
          <button
            className="gx-btn gx-btn-light"
            onClick={() => navigate("Settings")}
          >
            Configure fees
          </button>
        </div>
      )}
      <div className="gx-stats">
        <Stat
          label="Total members"
          value={people.length}
          detail={`${people.filter(p => p.active).length} active memberships`}
          accent
        />
        <Stat
          label="In the gym now"
          value={open.length}
          detail="Open visits right now"
        />
        <Stat
          label="Collected this month"
          value={money(collected)}
          detail={monthLabel(month)}
        />
        <Stat
          label="Outstanding fees"
          value={money(outstanding)}
          detail={`${people.filter(p => p.feeStatus === "Overdue").length} overdue members`}
        />
      </div>
      <div className="gx-dashboard-grid">
        <section className="gx-panel">
          <div className="gx-panel-heading">
            <div>
              <p className="gx-eyebrow">YOUR COMMUNITY</p>
              <h2>Members to follow up</h2>
            </div>
            <button className="gx-link" onClick={() => navigate("Members")}>
              View all members
            </button>
          </div>
          <div className="gx-table-wrap">
            <table className="gx-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Outstanding</th>
                  <th>Fee status</th>
                </tr>
              </thead>
              <tbody>
                {[...people]
                  .sort((a, b) => b.outstanding - a.outstanding)
                  .slice(0, 6)
                  .map(person => (
                    <tr key={person.id}>
                      <td>
                        <div className="gx-person">
                          <span className="gx-avatar">
                            {initials(person.name)}
                          </span>
                          <span>
                            <b>{person.name}</b>
                            <small>{person.phone}</small>
                          </span>
                        </div>
                      </td>
                      <td>{money(person.outstanding)}</td>
                      <td>
                        <Status value={person.feeStatus} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!people.length && (
            <Empty>Add your first member to get started.</Empty>
          )}
        </section>
        <section className="gx-panel gx-quick-actions">
          <div className="gx-panel-heading">
            <h2>Quick actions</h2>
          </div>
          <button onClick={() => setAdding(true)}>
            <Plus />
            <span>
              <b>Add member</b>
              <small>Membership and personal login</small>
            </span>
          </button>
          <button onClick={() => setRecording(true)}>
            <Plus />
            <span>
              <b>Record payment</b>
              <small>Keep dues and receipts in order</small>
            </span>
          </button>
          <button onClick={() => navigate("Attendance")}>
            <Activity />
            <span>
              <b>Attendance desk</b>
              <small>Check in and check out members</small>
            </span>
          </button>
          <button onClick={() => navigate("Training & progress")}>
            <Users />
            <span>
              <b>Training & progress</b>
              <small>Weights, workout logs, and PRs</small>
            </span>
          </button>
        </section>
        <section className="gx-panel">
          <div className="gx-panel-heading">
            <div>
              <p className="gx-eyebrow">RIGHT NOW</p>
              <h2>On the floor</h2>
            </div>
            <span className="gx-tag">{open.length} INSIDE</span>
          </div>
          <div className="gx-occupancy">
            {open.slice(0, 5).map(visit => (
              <div className="gx-floor-row" key={visit.id}>
                <span className="gx-avatar">{initials(visit.name)}</span>
                <div>
                  <b>{visit.name}</b>
                  <small>In since {istTime(visit.checkIn)} · IST</small>
                </div>
              </div>
            ))}
            {!open.length && (
              <Empty>The floor is clear. Ready for the next visit.</Empty>
            )}
          </div>
          <button
            className="gx-panel-link"
            onClick={() => navigate("Attendance")}
          >
            Open attendance
          </button>
        </section>
        <section className="gx-panel">
          <div className="gx-panel-heading">
            <div>
              <p className="gx-eyebrow">SHOWING UP ADDS UP</p>
              <h2>Consistency leaders</h2>
            </div>
            <Trophy size={20} />
          </div>
          <div className="gx-mini-leaders">
            {rankings.data?.rows.slice(0, 4).map(row => (
              <div key={row.memberId}>
                <span className="gx-rank gx-rank-top">#{row.rank}</span>
                <span>
                  <b>{row.name}</b>
                  <small>
                    {row.days} of {row.eligible} eligible days
                  </small>
                </span>
                <strong>{row.percentage}%</strong>
              </div>
            ))}
          </div>
          <button
            className="gx-panel-link"
            onClick={() => navigate("Leaderboard")}
          >
            View leaderboard
          </button>
        </section>
      </div>
      {adding && <AddMember onClose={() => setAdding(false)} />}
      {recording && <RecordPayment onClose={() => setRecording(false)} />}
    </>
  );
}
