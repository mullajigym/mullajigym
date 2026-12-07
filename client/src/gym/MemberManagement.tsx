import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import {
  dateLabel,
  firstMonthlyDue,
  istDay,
  istTime,
  money,
} from "@shared/gym";
import {
  Empty,
  ErrorBox,
  fail,
  Loading,
  Modal,
  Status,
  useRefresh,
} from "./common";
import {
  AffectedRecords,
  type ActionPreview,
  TestActionConfirmation,
  TestEntryActions,
  type TestEntryKind,
} from "./TestEntryActions";
import "./management.css";

type EditableMember = {
  id: number;
  name: string;
  phone: string;
  joinedOn: string;
  firstDueOn: string;
  login: string | null;
};
function EditMember({
  member,
  onClose,
}: {
  member: EditableMember;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    name: member.name,
    phone: member.phone,
    joinedOn: member.joinedOn,
    firstDueOn: member.firstDueOn,
    login: member.login || "",
    password: "",
  });
  const refresh = useRefresh();
  const save = trpc.gym.management.updateMember.useMutation({
    onError: fail,
    onSuccess: async () => {
      toast.success("Member details updated");
      onClose();
      await refresh();
    },
  });
  return (
    <Modal title="Edit member" onClose={onClose}>
      <form
        onSubmit={event => {
          event.preventDefault();
          const { password, ...details } = form;
          save.mutate({
            memberId: member.id,
            ...details,
            ...(password ? { password } : {}),
          });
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
              type="date"
              required
              min={form.joinedOn}
              value={form.firstDueOn}
              onChange={e => setForm({ ...form, firstDueOn: e.target.value })}
            />
            <small>Sets the schedule for future unissued monthly dues.</small>
          </label>
          <label className="gx-field">
            Member login
            <input
              required
              minLength={3}
              maxLength={320}
              autoComplete="off"
              value={form.login}
              onChange={e => setForm({ ...form, login: e.target.value })}
            />
          </label>
          <label className="gx-field">
            New password (optional)
            <input
              type="password"
              minLength={8}
              autoComplete="new-password"
              value={form.password}
              onChange={e => setForm({ ...form, password: e.target.value })}
            />
            <small>Leave blank to keep the current password.</small>
          </label>
        </div>
        <p className="gm-help">
          First month included. The first monthly billing date on this schedule
          is{" "}
          {form.joinedOn && form.firstDueOn
            ? dateLabel(firstMonthlyDue(form.joinedOn, form.firstDueOn))
            : "—"}
          . Existing dues, payments and issued receipts keep their recorded
          amounts and dates.
        </p>
        <div className="gx-form-actions">
          <button
            type="button"
            className="gx-btn gx-btn-light"
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="gx-btn" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save member details"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function MemberManagementActions({
  memberId,
  onDeleted,
}: {
  memberId: number;
  onDeleted: () => void;
}) {
  const records = trpc.gym.management.memberRecords.useQuery({ memberId });
  const metadata = trpc.gym.management.memberMeta.useQuery();
  const [editing, setEditing] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [preview, setPreview] = useState<ActionPreview>();
  const refresh = useRefresh();
  const archive = trpc.gym.management.archiveMember.useMutation({
    onError: fail,
    onSuccess: async () => {
      setArchiveConfirm(false);
      toast.success("Member removed from active members. History kept.");
      await refresh();
      onDeleted();
    },
  });
  const restore = trpc.gym.management.restoreMember.useMutation({
    onError: fail,
    onSuccess: async () => {
      setArchiveConfirm(false);
      toast.success("Member restored");
      await refresh();
    },
  });
  const prepare = trpc.gym.management.previewAction.useMutation({
    onError: fail,
    onSuccess: value => setPreview(value),
  });
  if (records.isLoading || metadata.isLoading)
    return <p className="gm-help">Loading member actions…</p>;
  if (records.error) return <ErrorBox message={records.error.message} />;
  if (metadata.error) return <ErrorBox message={metadata.error.message} />;
  if (!records.data) return null;
  const data = records.data;
  const memberMeta = metadata.data?.find(item => item.memberId === memberId);
  const pending = archive.isPending || restore.isPending || prepare.isPending;
  return (
    <section className="gm-member-actions" aria-label="Member administration">
      <div className="gm-action-bar">
        <div className="gm-badges">
          {data.archived && <Status value="Archived" />}
          {data.isTest && <Status value="Test" />}
        </div>
        <button
          type="button"
          className="gx-btn gx-btn-light"
          onClick={() => setEditing(true)}
        >
          Edit member
        </button>
        <button
          type="button"
          className="gx-btn gx-btn-light"
          disabled={pending}
          onClick={() => setArchiveConfirm(true)}
        >
          {data.archived ? "Restore member" : "Delete from active members"}
        </button>
        <button
          type="button"
          className="gx-btn gx-btn-light gm-danger-link"
          disabled={pending || !memberMeta?.canDelete}
          title={memberMeta?.deleteBlockedReason || undefined}
          onClick={() =>
            prepare.mutate({
              entityType: "member",
              entityId: memberId,
              action: "delete",
            })
          }
        >
          Delete Test Member
        </button>
        {!data.isTest && (
          <button
            type="button"
            className="gx-link"
            disabled={pending}
            onClick={() =>
              prepare.mutate({
                entityType: "member",
                entityId: memberId,
                action: "designate",
              })
            }
          >
            Designate member as test
          </button>
        )}
      </div>
      <p className="gm-help">
        Archive keeps the full history. Deleting is separate and requires server
        approval for isolated or explicitly designated test data.
      </p>
      {memberMeta?.deleteBlockedReason && (
        <p className="gm-help">{memberMeta.deleteBlockedReason}</p>
      )}
      {editing && (
        <EditMember member={data.member} onClose={() => setEditing(false)} />
      )}
      {archiveConfirm && (
        <Modal
          title={
            data.archived ? "Restore member" : "Delete member from active list"
          }
          onClose={() => setArchiveConfirm(false)}
        >
          <p className="gm-target">
            <strong>{data.member.name}</strong> · {data.member.phone}
          </p>
          <p className="gm-help">
            {data.archived
              ? "Restore this member’s access and previous membership status. Their saved records remain intact."
              : "Keep this profile, login and all financial, attendance and training history. The member cannot sign in, check in, or receive new monthly dues while archived."}
          </p>
          <AffectedRecords counts={data.counts} />
          <div className="gx-form-actions">
            <button
              className="gx-btn gx-btn-light"
              onClick={() => setArchiveConfirm(false)}
            >
              Cancel
            </button>
            <button
              className="gx-btn"
              disabled={pending}
              onClick={() =>
                data.archived
                  ? restore.mutate({ memberId })
                  : archive.mutate({ memberId })
              }
            >
              {pending
                ? "Saving…"
                : data.archived
                  ? "Confirm restore"
                  : "Confirm removal"}
            </button>
          </div>
        </Modal>
      )}
      {preview && (
        <TestActionConfirmation
          preview={preview}
          onClose={() => setPreview(undefined)}
          onComplete={preview.action === "delete" ? onDeleted : undefined}
        />
      )}
    </section>
  );
}

const kindLabels: Record<TestEntryKind, string> = {
  charge: "Due",
  payment: "Payment / receipt",
  visit: "Attendance",
  weight: "Weight",
  workout: "Workout",
  expense: "Expense",
};
function entryDetail(kind: TestEntryKind, data: Record<string, unknown>) {
  if (kind === "charge")
    return `${money(Number(data.amount))} · Due ${dateLabel(String(data.dueOn))}`;
  if (kind === "payment")
    return `${money(Number(data.amount))} · ${dateLabel(istDay(data.paidAt as Date))} ${istTime(data.paidAt as Date)} IST · ${data.method}`;
  if (kind === "visit")
    return `${dateLabel(istDay(data.checkIn as Date))} ${istTime(data.checkIn as Date)} IST → ${data.checkOut ? `${dateLabel(istDay(data.checkOut as Date))} ${istTime(data.checkOut as Date)} IST` : "Open visit"}`;
  if (kind === "weight")
    return `${data.kg} kg · ${dateLabel(String(data.measuredOn))}`;
  if (kind === "workout")
    return `${data.exercise} · ${data.sets} × ${data.reps} · ${data.weightKg} kg · ${dateLabel(String(data.performedOn))}`;
  return "";
}
export function MemberTestEntries({ memberId }: { memberId: number }) {
  const records = trpc.gym.management.memberRecords.useQuery({ memberId });
  const [filter, setFilter] = useState("all");
  if (records.isLoading) return <Loading />;
  if (records.error) return <ErrorBox message={records.error.message} />;
  const entries = records.data?.entries || [];
  const visible = entries.filter(
    entry => filter === "all" || entry.entityType === filter
  );
  return (
    <section className="gx-panel" aria-label="Manage test entries">
      <div className="gx-panel-heading">
        <div>
          <h2>Manage test entries</h2>
          <p>
            Review saved dues, receipts, attendance, weigh-ins and workouts.
            Live entries are protected.
          </p>
        </div>
        <label className="gx-field gx-inline-field">
          Entry type
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All entries</option>
            {Object.entries(kindLabels)
              .filter(([kind]) => kind !== "expense")
              .map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="gm-record-list">
        {visible.map(entry => (
          <article
            className="gm-record"
            key={`${entry.entityType}-${entry.entityId}`}
          >
            <div className="gm-record-summary">
              <span className="gm-record-kind">
                {kindLabels[entry.entityType]}
              </span>
              <h3>{entry.label}</h3>
              <p>{entryDetail(entry.entityType, entry.data)}</p>
              <Status value={entry.isTest ? "Test" : "Protected"} />
            </div>
            <TestEntryActions
              kind={entry.entityType}
              id={entry.entityId}
              entry={entry}
            />
          </article>
        ))}
      </div>
      {!visible.length && (
        <Empty>
          {entries.length
            ? "No entries match this type."
            : "No saved entries for this member."}
        </Empty>
      )}
      <p className="gm-help gm-panel-note">
        Individual test designations apply only to that entry. Removing a test
        payment also removes its allocations and refreshes outstanding totals.
        PRs are recalculated from the remaining workouts.
      </p>
    </section>
  );
}
