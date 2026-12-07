import { useState } from "react";
import { Plus, Search, UserRound } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { dateLabel, firstMonthlyDue, istDay, money } from "@shared/gym";
import "./fees.css";
import "./management.css";
import {
  Empty,
  ErrorBox,
  fail,
  initials,
  Intro,
  Loading,
  Modal,
  Stat,
  Status,
  useRefresh,
} from "./common";
import { MemberProfile } from "./Profile";
import { memberMatches, pendingFeeWhatsApp } from "@shared/member-contact";

export function Members() {
  const members = trpc.gym.members.useQuery();
  const management = trpc.gym.management.memberMeta.useQuery();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [adding, setAdding] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selected, setSelected] = useState<number>();
  if (selected)
    return (
      <MemberProfile
        memberId={selected}
        onBack={() => setSelected(undefined)}
      />
    );
  if (members.isLoading || management.isLoading) return <Loading />;
  if (members.error) return <ErrorBox message={members.error.message} />;
  if (management.error) return <ErrorBox message={management.error.message} />;
  const people = members.data || [];
  const metadata = new Map(management.data?.map(item => [item.memberId, item]));
  const visible = people.filter(
    person =>
      (includeArchived || !metadata.get(person.id)?.archived) &&
      memberMatches(
        search,
        person.name,
        person.phone,
        `GF-${person.id}`,
        `GF-${String(person.id).padStart(4, "0")}`
      ) &&
      (status === "All statuses" || person.feeStatus === status)
  );
  return (
    <>
      <Intro
        eyebrow="YOUR COMMUNITY"
        title="Members"
        description="Every member, their membership, and what’s due."
      >
        <button className="gx-btn" onClick={() => setAdding(true)}>
          <Plus size={18} />
          Add member
        </button>
      </Intro>
      <div className="gx-stats">
        <Stat label="Total members" value={people.length} accent />
        <Stat
          label="Active memberships"
          value={people.filter(p => p.active).length}
        />
        <Stat
          label="Outstanding fees"
          value={money(people.reduce((sum, p) => sum + p.outstanding, 0))}
        />
        <Stat
          label="Overdue members"
          value={people.filter(p => p.feeStatus === "Overdue").length}
        />
      </div>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Member directory</h2>
            <p>
              Open a profile for attendance, fees, weight, workouts, and PRs.
            </p>
          </div>
          <div className="gx-filters">
            <label className="gm-checkbox">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={e => setIncludeArchived(e.target.checked)}
              />
              Include archived
            </label>
            <label className="gx-search">
              <Search size={18} />
              <input
                aria-label="Search members"
                placeholder="Name, phone or member ID"
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
            </label>
            <select
              aria-label="Filter fee status"
              value={status}
              onChange={event => setStatus(event.target.value)}
            >
              {[
                "All statuses",
                "Paid",
                "Due",
                "Overdue",
                "Upcoming",
                "Not configured",
              ].map(item => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="gx-table-wrap">
          <table className="gx-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Phone</th>
                <th>Joined</th>
                <th>Next monthly due</th>
                <th>Amount due now</th>
                <th>Fee status</th>
                <th>Membership</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(person => (
                <tr key={person.id}>
                  <td>
                    <button
                      className="gx-person"
                      onClick={() => setSelected(person.id)}
                    >
                      <span className="gx-avatar">{initials(person.name)}</span>
                      <span>
                        <b>{person.name}</b>
                        <small>GF-{String(person.id).padStart(4, "0")}</small>
                      </span>
                    </button>
                  </td>
                  <td>{person.phone}</td>
                  <td>{dateLabel(person.joinedOn)}</td>
                  <td>{dateLabel(person.nextMonthlyDueOn)}</td>
                  <td>
                    <b>{money(person.outstanding)}</b>
                  </td>
                  <td>
                    <Status value={person.feeStatus} />
                  </td>
                  <td>
                    <div className="gm-badges">
                      <Status
                        value={
                          metadata.get(person.id)?.archived
                            ? "Archived"
                            : person.active
                              ? "Active"
                              : "Inactive"
                        }
                      />
                      {metadata.get(person.id)?.isTest && (
                        <Status value="Test" />
                      )}
                    </div>
                  </td>
                  <td>
                    <button
                      className="gx-link"
                      onClick={() => setSelected(person.id)}
                      aria-label={`View ${person.name}`}
                    >
                      View profile
                    </button>
                    <button
                      className="gx-link"
                      onClick={() => setSelected(person.id)}
                      aria-label={`Edit or delete ${person.name}`}
                    >
                      Edit / delete member
                    </button>
                    {pendingFeeWhatsApp(
                      person.name,
                      person.phone,
                      person.outstanding
                    ) && (
                      <a
                        className="gx-link"
                        href={
                          pendingFeeWhatsApp(
                            person.name,
                            person.phone,
                            person.outstanding
                          )!
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        WhatsApp fee reminder
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {visible.length === 0 && (
          <Empty>
            {people.length
              ? "No members match these filters."
              : "No members yet. Add your first member to get started."}
          </Empty>
        )}
      </section>
      {adding && <AddMember onClose={() => setAdding(false)} />}
    </>
  );
}
export function AddMember({ onClose }: { onClose: () => void }) {
  const refresh = useRefresh();
  const settings = trpc.gym.settings.useQuery();
  const [form, setForm] = useState({
    name: "",
    phone: "",
    joinedOn: istDay(),
    firstDueOn: istDay(),
    login: "",
    password: "",
    isTest: false,
  });
  const add = trpc.gym.addMember.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Member and login created");
      onClose();
    },
  });
  const nextMonthlyDueOn =
    form.joinedOn && form.firstDueOn && form.firstDueOn >= form.joinedOn
      ? firstMonthlyDue(form.joinedOn, form.firstDueOn)
      : null;
  return (
    <Modal title="Add a member" onClose={onClose}>
      <form
        onSubmit={event => {
          event.preventDefault();
          add.mutate(form);
        }}
      >
        <div className="gx-form-grid">
          <label className="gx-field">
            Full name
            <input
              required
              minLength={2}
              maxLength={160}
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="gx-field">
            Phone number
            <input
              type="tel"
              required
              minLength={8}
              maxLength={20}
              value={form.phone}
              onChange={e => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <label className="gx-field">
            Joining date
            <input
              type="date"
              required
              value={form.joinedOn}
              onChange={e => setForm({ ...form, joinedOn: e.target.value })}
            />
          </label>
          <label className="gx-field">
            Monthly due-date setting
            <input
              aria-label="Monthly due-date setting"
              type="date"
              required
              min={form.joinedOn}
              value={form.firstDueOn}
              onChange={e => setForm({ ...form, firstDueOn: e.target.value })}
            />
            <small>
              The joining month is included. This sets the recurring billing
              day.
            </small>
          </label>
          <label className="gx-field">
            Member login
            <input
              required
              minLength={3}
              autoComplete="off"
              placeholder="Email or unique login"
              value={form.login}
              onChange={e => setForm({ ...form, login: e.target.value })}
            />
          </label>
          <label className="gx-field">
            Temporary password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={form.password}
              onChange={e => setForm({ ...form, password: e.target.value })}
            />
          </label>
        </div>
        <label className="gm-checkbox gm-test-opt-in">
          <input
            type="checkbox"
            aria-label="Test member"
            checked={form.isTest}
            onChange={e => setForm({ ...form, isTest: e.target.checked })}
          />
          <span>
            Test member
            <small>
              Only select for fictional testing. Its profile and records can be
              permanently deleted using the test tools.
            </small>
          </span>
        </label>
        {settings.isLoading ? (
          <p className="gx-note">Loading your configured fees…</p>
        ) : settings.error ? (
          <ErrorBox message={settings.error.message} />
        ) : (
          <section
            className="gf-signup-summary"
            aria-label="New member billing summary"
          >
            <div>
              <span>Amount due at signup</span>
              <strong>
                {settings.data?.joiningFee === null ||
                settings.data?.joiningFee === undefined
                  ? "Not configured"
                  : money(settings.data.joiningFee)}
              </strong>
              <small>First month included</small>
            </div>
            <div>
              <span>Next monthly due</span>
              <strong>
                {nextMonthlyDueOn
                  ? dateLabel(nextMonthlyDueOn)
                  : "Choose a valid due-date setting"}
              </strong>
              <small>
                {settings.data?.monthlyFee === null ||
                settings.data?.monthlyFee === undefined
                  ? "Monthly fee not configured"
                  : `${money(settings.data.monthlyFee)} per month`}
              </small>
            </div>
          </section>
        )}
        <p className="gx-note">
          <UserRound size={17} />
          Share these login details directly with the member. Fees use your
          Settings. The joining fee covers the joining month; monthly billing
          starts the following month on the chosen schedule. Unset fees create
          no charge.
        </p>
        <div className="gx-form-actions">
          <button
            type="button"
            className="gx-btn gx-btn-light"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="gx-btn"
            disabled={add.isPending || settings.isLoading || !!settings.error}
          >
            {add.isPending ? "Creating…" : "Create member"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
