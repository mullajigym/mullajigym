import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { ErrorBox, fail, Modal, useRefresh } from "./common";
import "./management.css";

export type TestEntryKind =
  | "charge"
  | "payment"
  | "visit"
  | "weight"
  | "workout"
  | "expense";
export type ManagedEntry = {
  label: string;
  isTest: boolean;
  canModify: boolean;
  blockedReason?: string | null;
  data: Record<string, unknown>;
};
export type ActionPreview = {
  token: string;
  entityType: TestEntryKind | "member";
  entityId: number;
  action: "delete" | "designate";
  name: string;
  counts: Record<string, number>;
  isTest: boolean;
  allowed: boolean;
  blockedReason: string | null;
  expiresAt: Date | string;
};

const countNames: Record<string, string> = {
  profile: "Member profiles",
  profiles: "Member profiles",
  member: "Member profiles",
  members: "Member profiles",
  login: "Member logins",
  logins: "Member logins",
  accounts: "Member logins",
  charges: "Dues",
  dues: "Dues",
  payments: "Payments",
  receipts: "Issued receipts",
  allocations: "Payment allocations",
  visits: "Attendance visits",
  attendance: "Attendance visits",
  corrections: "Checkout corrections",
  checkoutCorrections: "Checkout corrections",
  fitnessProfiles: "Fitness profiles",
  fitnessEntries: "Food, water, measurement and workout entries",
  fitnessReceipts: "Saved-action retry records",
  projectedSetLinks: "Linked completed sets",
  passkeys: "Member passkeys",
  deviceSignins: "Member device sign-ins",
  signinChallenges: "Pending sign-in challenges",
  sessions: "Sign-in sessions",
  nfcConfirmations: "NFC confirmations",
  weights: "Weekly weigh-ins",
  workouts: "Workout entries",
  prs: "Derived PRs",
  expenses: "Expenses",
  charge: "Dues",
  payment: "Payments / receipts",
  visit: "Attendance visits",
  weight: "Weekly weigh-ins",
  workout: "Workout entries",
  expense: "Expenses",
};
export function AffectedRecords({
  counts,
}: {
  counts: Record<string, number>;
}) {
  return (
    <dl className="gm-counts" aria-label="Affected records">
      {Object.entries(counts).map(([key, count]) => (
        <div key={key}>
          <dt>{countNames[key] || key}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TestActionConfirmation({
  preview,
  onClose,
  onComplete,
}: {
  preview: ActionPreview;
  onClose: () => void;
  onComplete?: () => void | Promise<void>;
}) {
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const refresh = useRefresh();
  const designate = preview.action === "designate";
  const subject = preview.entityType === "member" ? "member" : "entry";
  const confirm = trpc.gym.management.confirmAction.useMutation({
    onError: fail,
    onSuccess: async () => {
      toast.success(
        designate ? "Test designation saved" : `Test ${subject} deleted`
      );
      onClose();
      await onComplete?.();
      await refresh();
    },
  });
  return (
    <Modal
      title={
        designate ? `Designate ${subject} as test` : `Delete test ${subject}`
      }
      onClose={onClose}
    >
      <form
        onSubmit={event => {
          event.preventDefault();
          confirm.mutate({
            token: preview.token,
            confirmName,
            ...(designate ? { reason: reason.trim() } : {}),
          });
        }}
      >
        <p className="gm-target">
          <strong>{preview.name}</strong>
        </p>
        <p className="gm-help">
          {designate
            ? "Explicitly marking this as test data permits test edits and permanent deletion of the records shown below. Only designate fictional test data."
            : `Permanently remove only this test ${subject} and its affected records. This cannot be undone.`}
        </p>
        <AffectedRecords counts={preview.counts} />
        {preview.entityType === "member" && (
          <p className="gm-help">
            PRs are calculated from workout entries and will be removed with
            those entries. Other members’ records are kept.
          </p>
        )}
        {!preview.allowed && (
          <ErrorBox
            message={
              preview.blockedReason || "The server does not permit this action."
            }
          />
        )}
        {preview.allowed && (
          <>
            {designate && (
              <label className="gx-field">
                Reason for test designation
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="Explain why these are fictional test records"
                />
              </label>
            )}
            <label className="gx-field">
              Type the exact name to confirm
              <input
                required
                aria-label="Confirmation name"
                autoComplete="off"
                value={confirmName}
                onChange={e => setConfirmName(e.target.value)}
              />
              <small>Enter: {preview.name}</small>
            </label>
          </>
        )}
        <div className="gx-form-actions">
          <button
            type="button"
            className="gx-btn gx-btn-light"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className={`gx-btn ${designate ? "" : "gm-btn-danger"}`}
            disabled={
              !preview.allowed ||
              confirmName !== preview.name ||
              (designate && reason.trim().length < 5) ||
              confirm.isPending
            }
          >
            {confirm.isPending
              ? "Saving…"
              : designate
                ? "Confirm test designation"
                : `Permanently delete test ${subject}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function istInput(value: unknown) {
  if (!value) return "";
  const date = new Date(value as string | Date);
  return Number.isNaN(date.getTime())
    ? ""
    : new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 19);
}
function instant(value: string) {
  return new Date(`${value}+05:30`).toISOString();
}
function textValue(value: unknown) {
  return value === null || value === undefined ? "" : String(value);
}
type FieldSpec = {
  key: string;
  label: string;
  type?: string;
  min?: number;
  max?: number;
  step?: string;
  optional?: boolean;
  options?: string[];
};
const methodField: FieldSpec = {
  key: "method",
  label: "Payment method",
  options: ["Cash", "UPI", "Bank transfer", "Card", "Other"],
};
const fields: Record<TestEntryKind, FieldSpec[]> = {
  charge: [
    {
      key: "amount",
      label: "Amount (INR)",
      type: "number",
      min: 0,
      step: "0.01",
    },
    { key: "dueOn", label: "Due date", type: "date" },
  ],
  payment: [
    {
      key: "amount",
      label: "Amount (INR)",
      type: "number",
      min: 0.01,
      step: "0.01",
    },
    {
      key: "paidAt",
      label: "Payment date and time (IST)",
      type: "datetime-local",
      step: "1",
    },
    {
      ...methodField,
      options: methodField.options?.filter(option => option !== "Card"),
    },
    { key: "note", label: "Payment note", optional: true },
  ],
  visit: [
    {
      key: "checkIn",
      label: "Check-in (IST)",
      type: "datetime-local",
      step: "1",
    },
    {
      key: "checkOut",
      label: "Checkout (IST)",
      type: "datetime-local",
      step: "1",
      optional: true,
    },
  ],
  weight: [
    { key: "measuredOn", label: "Weigh-in date", type: "date" },
    {
      key: "kg",
      label: "Body weight (kg)",
      type: "number",
      min: 1,
      max: 500,
      step: "0.01",
    },
  ],
  workout: [
    { key: "performedOn", label: "Workout date", type: "date" },
    { key: "exercise", label: "Exercise" },
    { key: "sets", label: "Sets", type: "number", min: 1, max: 100 },
    { key: "reps", label: "Repetitions", type: "number", min: 1, max: 1000 },
    {
      key: "weightKg",
      label: "Weight (kg)",
      type: "number",
      min: 0,
      max: 2000,
      step: "0.01",
    },
    { key: "note", label: "Workout note", optional: true },
  ],
  expense: [
    {
      key: "amount",
      label: "Amount (INR)",
      type: "number",
      min: 0.01,
      step: "0.01",
    },
    { key: "spentOn", label: "Expense date", type: "date" },
    { key: "category", label: "Category" },
    { key: "description", label: "Description" },
    methodField,
  ],
};
function EditTestEntry({
  kind,
  id,
  entry,
  onClose,
  onChanged,
}: {
  kind: TestEntryKind;
  id: number;
  entry: ManagedEntry;
  onClose: () => void;
  onChanged?: () => void | Promise<void>;
}) {
  const [form, setForm] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields[kind].map(field => [
        field.key,
        field.type === "datetime-local"
          ? istInput(entry.data[field.key])
          : field.key === "amount"
            ? String(Number(entry.data.amount) / 100)
            : textValue(entry.data[field.key]),
      ])
    )
  );
  const refresh = useRefresh();
  const save = trpc.gym.management.updateTestEntry.useMutation({
    onError: fail,
    onSuccess: async () => {
      toast.success("Test entry updated");
      onClose();
      await onChanged?.();
      await refresh();
    },
  });
  return (
    <Modal title="Edit test entry" onClose={onClose}>
      <form
        onSubmit={event => {
          event.preventDefault();
          const data = Object.fromEntries(
            fields[kind].map(field => {
              const value = form[field.key];
              return [
                field.key,
                field.key === "amount"
                  ? Math.round(Number(value) * 100)
                  : field.type === "number"
                    ? Number(value)
                    : field.type === "datetime-local"
                      ? value
                        ? instant(value)
                        : null
                      : value,
              ];
            })
          );
          save.mutate({ entityType: kind, entityId: id, data });
        }}
      >
        <p className="gm-target">
          <strong>{entry.label}</strong>
        </p>
        <p className="gm-help">
          Changes are limited to permitted test records. All date and time
          inputs use IST.
        </p>
        <div className="gx-form-grid">
          {fields[kind].map(field => (
            <label className="gx-field" key={field.key}>
              {field.label}
              {field.options ? (
                <select
                  value={form[field.key]}
                  required
                  onChange={e =>
                    setForm({ ...form, [field.key]: e.target.value })
                  }
                >
                  {!field.options.includes(form[field.key]) && (
                    <option value={form[field.key]}>
                      {form[field.key] || "Choose method"}
                    </option>
                  )}
                  {field.options.map(option => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              ) : (
                <input
                  required={!field.optional}
                  type={field.type || "text"}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={form[field.key]}
                  onChange={e =>
                    setForm({ ...form, [field.key]: e.target.value })
                  }
                />
              )}
            </label>
          ))}
        </div>
        {kind === "visit" && (
          <p className="gm-help">
            Leave checkout empty only when this visit is still open. A member
            can have only one open visit.
          </p>
        )}
        <div className="gx-form-actions">
          <button
            type="button"
            className="gx-btn gx-btn-light"
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="gx-btn" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save test entry"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TestEntryActions({
  kind,
  id,
  entry,
  onChanged,
}: {
  kind: TestEntryKind;
  id: number;
  entry?: ManagedEntry;
  onChanged?: () => void | Promise<void>;
}) {
  const [preview, setPreview] = useState<ActionPreview>();
  const [editing, setEditing] = useState(false);
  const prepare = trpc.gym.management.previewAction.useMutation({
    onError: fail,
    onSuccess: value => setPreview(value),
  });
  return (
    <div
      className="gm-entry-actions"
      aria-label={`Manage ${entry?.label || `${kind} ${id}`}`}
    >
      <button
        type="button"
        className="gx-link"
        disabled={!entry?.canModify}
        title={entry?.blockedReason || undefined}
        onClick={() => setEditing(true)}
      >
        Edit test entry
      </button>
      <button
        type="button"
        className="gx-link gm-danger-link"
        disabled={
          prepare.isPending || (entry !== undefined && !entry.canModify)
        }
        title={entry?.blockedReason || undefined}
        onClick={() =>
          prepare.mutate({ entityType: kind, entityId: id, action: "delete" })
        }
      >
        Delete test entry
      </button>
      {!entry?.isTest && (
        <button
          type="button"
          className="gx-link"
          disabled={prepare.isPending}
          onClick={() =>
            prepare.mutate({
              entityType: kind,
              entityId: id,
              action: "designate",
            })
          }
        >
          Designate as test
        </button>
      )}
      {entry?.blockedReason && (
        <small className="gm-protected">{entry.blockedReason}</small>
      )}
      {preview && (
        <TestActionConfirmation
          preview={preview}
          onClose={() => setPreview(undefined)}
          onComplete={onChanged}
        />
      )}
      {editing && entry && (
        <EditTestEntry
          kind={kind}
          id={id}
          entry={entry}
          onClose={() => setEditing(false)}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}
