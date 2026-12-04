import { useState } from "react";
import { Plus, ReceiptText, Search } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, istTime, money } from "@shared/gym";
import { useGymAccount } from "./Auth";
import { FeeSetup } from "./FeeSetup";
import {
  Empty,
  ErrorBox,
  fail,
  Intro,
  Loading,
  Modal,
  type Profile,
  Stat,
  Status,
  useRefresh,
} from "./common";

export function PaymentHistory({
  payments,
}: {
  payments: Profile["fees"]["payments"];
}) {
  const [selected, setSelected] = useState<(typeof payments)[number]>();
  return (
    <>
      <div
        className="gx-table-wrap"
        role="region"
        aria-label="Payment history; scroll horizontally for all columns"
        tabIndex={0}
      >
        <table className="gx-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Paid on · IST</th>
              <th>Method</th>
              <th>Amount</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {payments.map(payment => (
              <tr key={payment.id}>
                <td>
                  <button
                    className="gx-link"
                    onClick={() => setSelected(payment)}
                  >
                    {payment.receipt}
                  </button>
                </td>
                <td>
                  {dateLabel(istDay(payment.paidAt))} ·{" "}
                  {istTime(payment.paidAt)}
                </td>
                <td>{payment.method}</td>
                <td>
                  <b>{money(payment.amount)}</b>
                </td>
                <td>{payment.note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!payments.length && <Empty>No payments recorded.</Empty>}
      {selected && (
        <Modal title="Payment receipt" onClose={() => setSelected(undefined)}>
          <div className="gx-receipt">
            <ReceiptText size={32} />
            <h3>{selected.receipt}</h3>
            <strong>{money(selected.amount)}</strong>
            <dl>
              <dt>Payment method</dt>
              <dd>{selected.method}</dd>
              <dt>Recorded on · IST</dt>
              <dd>
                {dateLabel(istDay(selected.paidAt))} ·{" "}
                {istTime(selected.paidAt)}
              </dd>
              <dt>Note</dt>
              <dd>{selected.note || "—"}</dd>
            </dl>
            <p>
              Payment amount and receipt are kept independently of later fee
              changes.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
export function MemberFees({ profile }: { profile: Profile }) {
  const fees = profile.fees;
  return (
    <>
      <div className="gx-stats">
        <Stat label="Outstanding now" value={money(fees.outstanding)} accent />
        <Stat label="Total paid" value={money(fees.totalPaid)} />
        <Stat label="Advance credit" value={money(fees.credit)} />
        <Stat label="Fee status" value={<Status value={fees.status} />} />
      </div>
      <section
        className="gx-panel gf-next-monthly"
        aria-label="Monthly billing schedule"
      >
        <div>
          <span>Next monthly due</span>
          <strong>{dateLabel(fees.nextMonthlyDueOn)}</strong>
        </div>
        <p>
          The joining fee includes the joining month. Monthly billing starts the
          following month on your due-date setting.
        </p>
      </section>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <div>
            <h2>Charges & dues</h2>
            <p>
              The one-time joining fee includes the first month. Later monthly
              charges appear when due.
            </p>
          </div>
        </div>
        <div
          className="gx-table-wrap"
          role="region"
          aria-label="Charges and dues; scroll horizontally for all columns"
          tabIndex={0}
        >
          <table className="gx-table">
            <thead>
              <tr>
                <th>Charge</th>
                <th>Due date</th>
                <th>Amount</th>
                <th>Paid</th>
                <th>Remaining</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {fees.charges.map(charge => (
                <tr key={charge.id}>
                  <td>
                    {charge.kind === "joining"
                      ? "Joining fee · First month included"
                      : `Monthly · ${charge.chargeKey.slice(8)}`}
                  </td>
                  <td>{dateLabel(charge.dueOn)}</td>
                  <td>{money(charge.amount)}</td>
                  <td>{money(charge.paid)}</td>
                  <td>{money(charge.remaining)}</td>
                  <td>
                    <Status value={charge.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!fees.charges.length && (
          <Empty>
            No charges yet. The administrator configures fees and creates dues.
          </Empty>
        )}
      </section>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <h2>Payment history</h2>
        </div>
        <PaymentHistory payments={fees.payments} />
      </section>
    </>
  );
}
export function Fees() {
  const members = trpc.gym.members.useQuery();
  const payments = trpc.gym.payments.useQuery();
  const settings = trpc.gym.settings.useQuery();
  const [recording, setRecording] = useState(false);
  const [paymentMember, setPaymentMember] = useState<number>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("Due now");
  const refresh = useRefresh();
  const generate = trpc.gym.generateDues.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success("Due charges created. Existing dues kept unchanged.");
    },
  });
  if (members.isLoading || payments.isLoading || settings.isLoading)
    return <Loading />;
  if (members.error || payments.error || settings.error)
    return (
      <ErrorBox
        message={(members.error || payments.error || settings.error)!.message}
      />
    );
  const people = members.data || [],
    history = payments.data || [];
  const visible = people
    .filter(
      person =>
        `${person.name} ${person.phone}`
          .toLowerCase()
          .includes(search.toLowerCase()) &&
        (filter === "All members" ||
          (filter === "Due now"
            ? person.outstanding > 0
            : filter === "Upcoming"
              ? person.upcomingAmount > 0
              : person.feeStatus === filter))
    )
    .sort(
      (a, b) =>
        b.outstanding - a.outstanding || a.nextDueOn.localeCompare(b.nextDueOn)
    );
  return (
    <>
      <Intro
        eyebrow="YOUR MEMBERSHIP LEDGER"
        title="Fees & payments"
        description="Set your fee amounts, then see exactly which members need to pay."
      >
        <button
          className="gx-btn gx-btn-light"
          disabled={
            generate.isPending ||
            (settings.data!.joiningFee === null &&
              settings.data!.monthlyFee === null)
          }
          onClick={() => generate.mutate()}
        >
          Create due charges
        </button>
        <button
          className="gx-btn"
          onClick={() => {
            setPaymentMember(undefined);
            setRecording(true);
          }}
        >
          <Plus size={18} />
          Record payment
        </button>
      </Intro>
      <FeeSetup
        key={`${settings.data!.joiningFee}:${settings.data!.monthlyFee}`}
        config={settings.data!}
      />
      <div className="gx-stats">
        <Stat
          label="Collected this month"
          value={money(
            history
              .filter(
                p => istDay(p.paidAt).slice(0, 7) === istDay().slice(0, 7)
              )
              .reduce((sum, p) => sum + p.amount, 0)
          )}
          accent
        />
        <Stat
          label="Outstanding now"
          value={money(people.reduce((sum, p) => sum + p.outstanding, 0))}
        />
        <Stat
          label="Overdue members"
          value={people.filter(p => p.feeStatus === "Overdue").length}
        />
        <Stat label="Payments recorded" value={history.length} />
      </div>
      <section className="gx-panel" aria-label="Member dues">
        <div className="gx-panel-heading">
          <div>
            <h2>Who needs to pay</h2>
            <p>
              Joining dues and monthly dues shown separately. Record a payment
              to update the balance.
            </p>
          </div>
          <div className="gf-dues-toolbar">
            <label className="gx-search">
              <Search size={18} />
              <input
                aria-label="Search member dues"
                placeholder="Search name or phone"
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
            </label>
            <select
              aria-label="Filter member dues"
              value={filter}
              onChange={event => setFilter(event.target.value)}
            >
              {[
                "Due now",
                "Overdue",
                "Due",
                "Upcoming",
                "Paid",
                "All members",
              ].map(value => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="gf-dues-caption">
          {visible.length} {visible.length === 1 ? "member" : "members"} shown ·
          Balances use the amounts originally billed.
        </p>
        <div className="gx-table-wrap">
          <table className="gx-table gf-dues-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Joining due</th>
                <th>Monthly due</th>
                <th>Total due now</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(person => (
                <tr key={person.id}>
                  <td>
                    <b>{person.name}</b>
                    <small>
                      Next monthly due · {dateLabel(person.nextMonthlyDueOn)}
                    </small>
                  </td>
                  <td>{money(person.joiningDue)}</td>
                  <td>{money(person.monthlyDue)}</td>
                  <td className="gf-dues-cell">
                    {money(person.outstanding)}
                    {person.upcomingAmount > 0 && (
                      <small>Upcoming · {money(person.upcomingAmount)}</small>
                    )}
                  </td>
                  <td>
                    <Status value={person.feeStatus} />
                  </td>
                  <td>
                    <button
                      className="gx-link"
                      onClick={() => {
                        setPaymentMember(person.id);
                        setRecording(true);
                      }}
                      aria-label={`Record payment for ${person.name}`}
                    >
                      Record payment
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && (
          <Empty>
            {filter === "Due now"
              ? "No members have fees due right now."
              : "No members match these filters."}
          </Empty>
        )}
      </section>
      <section className="gx-panel">
        <div className="gx-panel-heading">
          <h2>All payments</h2>
        </div>
        <div className="gx-table-wrap">
          <table className="gx-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Receipt</th>
                <th>Paid on · IST</th>
                <th>Method</th>
                <th>Amount</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {history.map(payment => (
                <tr key={payment.id}>
                  <td>
                    <b>{payment.name}</b>
                  </td>
                  <td>{payment.receipt}</td>
                  <td>{dateLabel(istDay(payment.paidAt))}</td>
                  <td>{payment.method}</td>
                  <td>
                    <b>{money(payment.amount)}</b>
                  </td>
                  <td>{payment.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!history.length && <Empty>No payments recorded.</Empty>}
      </section>
      {recording && (
        <RecordPayment
          memberId={paymentMember}
          onClose={() => setRecording(false)}
        />
      )}
    </>
  );
}
export function RecordPayment({
  memberId,
  onClose,
}: {
  memberId?: number;
  onClose: () => void;
}) {
  const members = trpc.gym.members.useQuery();
  const [selected, setSelected] = useState(memberId || 0);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<
    "Cash" | "UPI" | "Bank transfer" | "Other"
  >("Cash");
  const [note, setNote] = useState("");
  const refresh = useRefresh();
  const save = trpc.gym.recordPayment.useMutation({
    onError: fail,
    onSuccess: async result => {
      await refresh();
      toast.success("Payment saved", { description: result.receipt });
      onClose();
    },
  });
  return (
    <Modal title="Record a payment" onClose={onClose}>
      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({
            memberId: selected,
            amount: Math.round(Number(amount) * 100),
            method,
            note,
          });
        }}
      >
        <label className="gx-field">
          Member
          <select
            required
            value={selected || ""}
            onChange={e => setSelected(Number(e.target.value))}
          >
            <option value="" disabled>
              Choose a member
            </option>
            {members.data?.map(person => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <div className="gx-form-grid">
          <label className="gx-field">
            Amount received (₹)
            <input
              required
              type="number"
              min="0.01"
              max="1000000"
              step="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          </label>
          <label className="gx-field">
            Method
            <select
              value={method}
              onChange={e => setMethod(e.target.value as typeof method)}
            >
              {["Cash", "UPI", "Bank transfer", "Other"].map(item => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="gx-field">
          Note
          <input
            maxLength={500}
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </label>
        <p className="gx-note">
          Payments settle the oldest unpaid charges first. Any remaining amount
          is saved as advance credit.
        </p>
        <div className="gx-form-actions">
          <button className="gx-btn" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save payment"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
