import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, istTime, visitMinutes } from "@shared/gym";
import { useGymAccount } from "./Auth";
import {
  Empty,
  ErrorBox,
  fail,
  initials,
  Intro,
  Loading,
  Modal,
  MonthPicker,
  type Profile,
  Stat,
  useRefresh,
} from "./common";

export function VisitHistory({
  visits,
  month,
}: {
  visits: Profile["visits"];
  month: string;
}) {
  const rows = visits.filter(visit => istDay(visit.checkIn).startsWith(month));
  return (
    <div className="gx-panel">
      <div className="gx-panel-heading">
        <h2>Visit history</h2>
        <p>All times in IST. Each visit keeps its own check-in and checkout.</p>
      </div>
      <div
        className="gx-table-wrap"
        role="region"
        aria-label="Visit history; scroll horizontally for all columns"
        tabIndex={0}
      >
        <table className="gx-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Check-in</th>
              <th>Checkout</th>
              <th>Time in gym</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(visit => (
              <tr key={visit.id}>
                <td>{dateLabel(istDay(visit.checkIn))}</td>
                <td>{istTime(visit.checkIn)}</td>
                <td>
                  {visit.checkOut
                    ? `${istDay(visit.checkOut) !== istDay(visit.checkIn) ? dateLabel(istDay(visit.checkOut)) + " · " : ""}${istTime(visit.checkOut)}`
                    : "Currently inside"}
                </td>
                <td>
                  {visit.checkOut
                    ? `${visitMinutes(visit.checkIn, visit.checkOut)} min`
                    : "In progress"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Empty>No visits in this month.</Empty>}
    </div>
  );
}
export function Attendance({
  month,
  setMonth,
  searchOnly = false,
}: {
  month: string;
  setMonth: (month: string) => void;
  searchOnly?: boolean;
}) {
  const { account } = useGymAccount();
  const attendance = trpc.gym.attendance.useQuery(
    { month },
    { refetchInterval: 15000 }
  );
  const members = trpc.gym.members.useQuery();
  const corrections = trpc.gym.corrections.useQuery(undefined, {
    enabled: account.role === "admin",
  });
  const [search, setSearch] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);
  const [correcting, setCorrecting] =
    useState<NonNullable<typeof attendance.data>[number]>();
  const refresh = useRefresh();
  const checkIn = trpc.gym.checkIn.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Member checked in");
    },
  });
  const checkOut = trpc.gym.checkOut.useMutation({
    onError: fail,
    onSuccess: async result => {
      await refresh();
      toast.success(`Checked out · ${result.minutes} min`, {
        description: `${istTime(result.start)} to ${istTime(result.end)} · IST`,
      });
    },
  });
  if (attendance.isLoading || members.isLoading) return <Loading />;
  if (attendance.error || members.error)
    return <ErrorBox message={(attendance.error || members.error)!.message} />;
  const visits = attendance.data || [],
    people = members.data || [],
    open = visits.filter(v => !v.checkOut);
  const matches = (name: string, phone: string) =>
    `${name} ${phone}`
      .toLowerCase()
      .replaceAll(" ", "")
      .includes(search.toLowerCase().replaceAll(" ", ""));
  return (
    <>
      <Intro
        eyebrow="THE GYM FLOOR"
        title={searchOnly ? "Member search" : "Attendance"}
        description="A quick check-in. A proper checkout. Every visit saved."
      >
        <MonthPicker value={month} onChange={setMonth} />
        <button className="gx-btn" onClick={() => setCheckingIn(true)}>
          <Plus size={18} />
          Check in member
        </button>
      </Intro>
      <div className="gx-stats">
        <Stat label="Currently in gym" value={open.length} accent />
        <Stat
          label="Visits today"
          value={visits.filter(v => istDay(v.checkIn) === istDay()).length}
        />
        <Stat
          label="Completed in selected month"
          value={
            visits.filter(
              v => v.checkOut && istDay(v.checkIn).startsWith(month)
            ).length
          }
        />
        <Stat label="Local time zone" value="IST" detail="Asia/Kolkata" />
      </div>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <h2>{searchOnly ? "Find a member" : "Currently in gym"}</h2>
          <label className="gx-search">
            <Search size={18} />
            <input
              aria-label="Search attendance"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search name or phone"
            />
          </label>
        </div>
        {searchOnly ? (
          <div className="gx-occupancy">
            {people
              .filter(p => matches(p.name, p.phone))
              .map(person => (
                <div className="gx-floor-row" key={person.id}>
                  <span className="gx-avatar">{initials(person.name)}</span>
                  <div>
                    <b>{person.name}</b>
                    <small>
                      {person.phone} · {person.active ? "Active" : "Inactive"}
                    </small>
                  </div>
                  <button
                    className="gx-btn gx-btn-light"
                    disabled={
                      !person.active ||
                      open.some(v => v.memberId === person.id) ||
                      checkIn.isPending
                    }
                    onClick={() => checkIn.mutate({ memberId: person.id })}
                  >
                    {open.some(v => v.memberId === person.id)
                      ? "Already inside"
                      : "Check in"}
                  </button>
                </div>
              ))}
          </div>
        ) : (
          <div className="gx-occupancy">
            {open
              .filter(v => matches(v.name, v.phone))
              .map(visit => (
                <div className="gx-floor-row" key={visit.id}>
                  <span className="gx-avatar">{initials(visit.name)}</span>
                  <div>
                    <b>{visit.name}</b>
                    <small>
                      {dateLabel(istDay(visit.checkIn))} · In at{" "}
                      {istTime(visit.checkIn)}
                    </small>
                  </div>
                  <span className="gx-elapsed">
                    {visitMinutes(visit.checkIn, new Date())} min
                  </span>
                  <button
                    className="gx-btn gx-btn-light"
                    disabled={checkOut.isPending}
                    onClick={() => checkOut.mutate({ visitId: visit.id })}
                  >
                    Check out
                  </button>
                  {account.role === "admin" && (
                    <button
                      className="gx-link"
                      onClick={() => setCorrecting(visit)}
                    >
                      Fix checkout
                    </button>
                  )}
                </div>
              ))}
            {!open.filter(v => matches(v.name, v.phone)).length && (
              <Empty>No open visits match this search.</Empty>
            )}
          </div>
        )}
      </section>
      {!searchOnly && (
        <section className="gx-panel">
          <div className="gx-panel-heading">
            <h2>Visit history</h2>
            <p>Durations use the recorded timestamps.</p>
          </div>
          <div className="gx-table-wrap">
            <table className="gx-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Date</th>
                  <th>Check-in</th>
                  <th>Checkout</th>
                  <th>Duration</th>
                  {account.role === "admin" && <th></th>}
                </tr>
              </thead>
              <tbody>
                {visits
                  .filter(
                    v =>
                      v.checkOut &&
                      matches(v.name, v.phone) &&
                      istDay(v.checkIn).startsWith(month)
                  )
                  .map(visit => (
                    <tr key={visit.id}>
                      <td>
                        <b>{visit.name}</b>
                      </td>
                      <td>{dateLabel(istDay(visit.checkIn))}</td>
                      <td>{istTime(visit.checkIn)}</td>
                      <td>{visit.checkOut ? istTime(visit.checkOut) : "—"}</td>
                      <td>
                        {visit.checkOut
                          ? `${visitMinutes(visit.checkIn, visit.checkOut)} min`
                          : "—"}
                      </td>
                      {account.role === "admin" && (
                        <td>
                          <button
                            className="gx-link"
                            onClick={() => setCorrecting(visit)}
                          >
                            Correct checkout
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {account.role === "admin" && !!corrections.data?.length && (
        <section className="gx-panel">
          <div className="gx-panel-heading">
            <h2>Checkout correction audit</h2>
          </div>
          <div className="gx-table-wrap">
            <table className="gx-table">
              <thead>
                <tr>
                  <th>Visit</th>
                  <th>Corrected checkout · IST</th>
                  <th>Reason</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {corrections.data.map(c => (
                  <tr key={c.id}>
                    <td>#{c.visitId}</td>
                    <td>
                      {dateLabel(istDay(c.correctedCheckOut))} ·{" "}
                      {istTime(c.correctedCheckOut)}
                    </td>
                    <td>{c.reason}</td>
                    <td>{c.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {checkingIn && (
        <CheckIn onClose={() => setCheckingIn(false)} month={month} />
      )}
      {correcting && (
        <Correction
          visit={correcting}
          onClose={() => setCorrecting(undefined)}
        />
      )}
    </>
  );
}
function CheckIn({ onClose, month }: { onClose: () => void; month: string }) {
  const people = trpc.gym.members.useQuery();
  const visits = trpc.gym.attendance.useQuery({ month });
  const [query, setQuery] = useState("");
  const refresh = useRefresh();
  const save = trpc.gym.checkIn.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Member checked in");
      onClose();
    },
  });
  return (
    <Modal title="Check in a member" onClose={onClose}>
      <label className="gx-field">
        Search by name or phone
        <input
          autoComplete="off"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Start typing…"
        />
      </label>
      <div className="gx-checkin-list">
        {people.data
          ?.filter(p =>
            `${p.name}${p.phone}`
              .toLowerCase()
              .replaceAll(" ", "")
              .includes(query.toLowerCase().replaceAll(" ", ""))
          )
          .map(person => {
            const inside = visits.data?.some(
              v => v.memberId === person.id && !v.checkOut
            );
            return (
              <div className="gx-floor-row" key={person.id}>
                <span className="gx-avatar">{initials(person.name)}</span>
                <div>
                  <b>{person.name}</b>
                  <small>{person.phone}</small>
                </div>
                <button
                  className="gx-btn gx-btn-light"
                  disabled={!person.active || inside || save.isPending}
                  onClick={() => save.mutate({ memberId: person.id })}
                >
                  {!person.active
                    ? "Inactive"
                    : inside
                      ? "Already inside"
                      : "Check in"}
                </button>
              </div>
            );
          })}
      </div>
      <p className="gx-note">
        Fee dues do not block entry. Only one visit may be open at a time.
      </p>
    </Modal>
  );
}
function Correction({
  visit,
  onClose,
}: {
  visit: { id: number; name: string; checkIn: Date; checkOut: Date | null };
  onClose: () => void;
}) {
  const initial = visit.checkOut || new Date();
  const [value, setValue] = useState(
    new Date(initial.getTime() + 330 * 60000).toISOString().slice(0, 16)
  );
  const [reason, setReason] = useState("");
  const refresh = useRefresh();
  const save = trpc.gym.correctCheckout.useMutation({
    onError: fail,
    onSuccess: async result => {
      await refresh();
      toast.success(`Correction saved · ${result.minutes} min`);
      onClose();
    },
  });
  return (
    <Modal title="Correct checkout" onClose={onClose}>
      <p>
        {visit.name} · Checked in {dateLabel(istDay(visit.checkIn))} at{" "}
        {istTime(visit.checkIn)}
      </p>
      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({
            visitId: visit.id,
            checkOut: new Date(`${value}:00+05:30`).toISOString(),
            reason,
          });
        }}
      >
        <label className="gx-field">
          Actual checkout · IST
          <input
            type="datetime-local"
            required
            value={value}
            onChange={e => setValue(e.target.value)}
          />
        </label>
        <label className="gx-field">
          Reason for correction
          <textarea
            required
            minLength={5}
            maxLength={500}
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="e.g. Member forgot to check out"
          />
        </label>
        <p className="gx-note">
          Your name, the previous checkout, and this reason are saved in the
          audit trail.
        </p>
        <div className="gx-form-actions">
          <button className="gx-btn" disabled={save.isPending}>
            Save correction
          </button>
        </div>
      </form>
    </Modal>
  );
}
