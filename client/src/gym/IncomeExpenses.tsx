import { useState } from "react";
import { Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, istTime, money } from "@shared/gym";
import { TestEntryActions } from "./TestEntryActions";
import {
  Empty,
  ErrorBox,
  fail,
  Intro,
  Loading,
  Modal,
  MonthPicker,
  Stat,
  useRefresh,
} from "./common";
import "./finance.css";
import { ExpenseBill, readBillFile } from "./ExpenseBill";

const categories = [
  "Rent",
  "Salaries",
  "Utilities",
  "Equipment",
  "Maintenance",
  "Supplies",
  "Other",
];
const methods = ["Cash", "UPI", "Bank transfer", "Card", "Other"] as const;

function requestId() {
  // randomUUID requires HTTPS on some browsers; the gym's LAN preview uses HTTP.
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function AddExpense({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (date: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(istDay());
  const [category, setCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<(typeof methods)[number]>("Cash");
  const [isTest, setIsTest] = useState(false);
  const [key] = useState(requestId);
  const [bill, setBill] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const uploadBill = trpc.gym.finances.uploadBill.useMutation();
  const refresh = useRefresh();
  const save = trpc.gym.finances.addExpense.useMutation({
    onError: fail,
  });
  return (
    <Modal
      title="Add expense"
      onClose={() => !save.isPending && !saving && onClose()}
    >
      <form
        onSubmit={async event => {
          event.preventDefault();
          if (save.isPending || saving) return;
          if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
            toast.error("Enter an INR amount with up to two decimal places.");
            return;
          }
          const [rupees, paise = ""] = amount.split(".");
          const value = Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
          if (
            !Number.isSafeInteger(value) ||
            value <= 0 ||
            value > 2_147_483_647
          ) {
            toast.error("Enter an amount between ₹0.01 and ₹2,14,74,836.47.");
            return;
          }
          setSaving(true);
          try {
            const document = bill ? await readBillFile(bill) : null;
            const result = await save.mutateAsync({
              amount: value,
              spentOn,
              category: category === "Other" ? customCategory : category,
              description,
              method,
              requestId: key,
              isTest,
            });
            if (document)
              await uploadBill.mutateAsync({
                expenseId: result.id,
                ...document,
                expectedHash: null,
              });
            await refresh();
            toast.success(
              document
                ? "Expense and private bill saved"
                : result.created
                  ? "Expense saved"
                  : "Expense already saved"
            );
            onSaved(spentOn);
          } catch (error) {
            toast.error((error as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="gx-form-grid">
          <label className="gx-field">
            Amount (₹)
            <input
              type="number"
              inputMode="decimal"
              required
              min="0.01"
              max="21474836.47"
              step="0.01"
              value={amount}
              onChange={event => setAmount(event.target.value)}
              disabled={save.isPending || saving}
            />
          </label>
          <label className="gx-field">
            Expense date · IST
            <input
              type="date"
              required
              max={istDay()}
              value={spentOn}
              onChange={event => setSpentOn(event.target.value)}
              disabled={save.isPending || saving}
            />
          </label>
          <label className="gx-field">
            Category
            <select
              aria-label="Category"
              required
              value={category}
              onChange={event => setCategory(event.target.value)}
              disabled={save.isPending || saving}
            >
              <option value="" disabled>
                Choose a category
              </option>
              {categories.map(item => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="gx-field">
            Payment method
            <select
              value={method}
              onChange={event => setMethod(event.target.value as typeof method)}
              disabled={save.isPending || saving}
            >
              {methods.map(item => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        {category === "Other" && (
          <label className="gx-field">
            Custom category
            <input
              required
              maxLength={100}
              value={customCategory}
              onChange={event => setCustomCategory(event.target.value)}
              disabled={save.isPending || saving}
            />
          </label>
        )}
        <label className="gx-field">
          Description
          <textarea
            aria-label="Description"
            required
            maxLength={1000}
            rows={3}
            value={description}
            onChange={event => setDescription(event.target.value)}
            disabled={save.isPending || saving}
          />
        </label>
        <label className="gx-field">
          Bill / receipt (optional)
          <input
            type="file"
            aria-label="Bill / receipt (optional)"
            accept="image/jpeg,image/png,application/pdf"
            disabled={saving}
            onChange={event => setBill(event.target.files?.[0] || null)}
          />
          <small>
            JPG, PNG or PDF · up to 2 MB · administrator access only.
          </small>
        </label>
        <label className="gf-expense-test">
          <input
            type="checkbox"
            checked={isTest}
            onChange={event => setIsTest(event.target.checked)}
            disabled={save.isPending || saving}
          />{" "}
          This is a test entry
        </label>
        <p className="gx-note">
          Use the date the expense was paid. Past dates are allowed. Test
          entries can be edited or deleted with confirmation.
        </p>
        <div className="gx-form-actions">
          <button
            type="button"
            className="gx-btn gx-btn-light"
            disabled={save.isPending || saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="gx-btn" disabled={save.isPending || saving}>
            {save.isPending || saving ? "Saving…" : "Save expense"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function IncomeExpenses({
  month,
  setMonth,
}: {
  month: string;
  setMonth: (value: string) => void;
}) {
  const query = trpc.gym.finances.summary.useQuery({ month });
  const refresh = useRefresh();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("All records");
  const [receiptId, setReceiptId] = useState<number>();
  const summary = query.data;
  const visible =
    summary?.ledger.filter(
      row =>
        filter === "All records" ||
        row.kind === (filter === "Income" ? "income" : "expense")
    ) || [];
  const selected = summary?.receipts.find(receipt => receipt.id === receiptId);
  return (
    <>
      <Intro
        eyebrow="Gym finances"
        title="Income & Expenses"
        description="Fee receipts and paid expenses, grouped by their payment date in IST."
      >
        <MonthPicker value={month} onChange={setMonth} />
        <button className="gx-btn" onClick={() => setAdding(true)}>
          <Plus size={18} /> Add expense
        </button>
      </Intro>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorBox message={query.error.message} />
      ) : (
        summary && (
          <>
            <div className="gx-stats gf-finance-stats">
              <Stat
                label="Income"
                value={money(summary.income)}
                detail={`${summary.receiptCount} fee ${summary.receiptCount === 1 ? "receipt" : "receipts"}`}
                accent
              />
              <Stat
                label="Expenses"
                value={money(summary.expenses)}
                detail={`${summary.expenseCount} ${summary.expenseCount === 1 ? "expense" : "expenses"}`}
              />
              <Stat
                label="Surplus"
                value={money(summary.totalSurplus)}
                detail="Income minus expenses"
              />
            </div>
            <section
              className="gx-panel"
              aria-label="Income and expense ledger"
            >
              <div className="gx-panel-heading">
                <div>
                  <h2>Monthly ledger</h2>
                  <p>
                    Each fee receipt appears once. Unpaid dues are excluded.
                  </p>
                </div>
                <select
                  className="gf-finance-filter"
                  aria-label="Filter ledger"
                  value={filter}
                  onChange={event => setFilter(event.target.value)}
                >
                  {["All records", "Income", "Expenses"].map(value => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </div>
              <div className="gx-table-wrap">
                <table className="gx-table gf-finance-table">
                  <thead>
                    <tr>
                      <th>Date · IST</th>
                      <th>Record</th>
                      <th>Category / details</th>
                      <th>Method</th>
                      <th>Amount</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(row => {
                      const expense =
                        row.kind === "expense"
                          ? summary.expenseRows.find(item => item.id === row.id)
                          : undefined;
                      return (
                        <tr key={row.key}>
                          <td>{dateLabel(row.occurredOn)}</td>
                          <td>
                            {row.kind === "income" ? (
                              <button
                                className="gx-link"
                                onClick={() => setReceiptId(row.id)}
                              >
                                {row.reference}
                              </button>
                            ) : (
                              <b>{row.reference}</b>
                            )}
                            <small>{row.memberName || "Expense"}</small>
                          </td>
                          <td>
                            <b>{row.category}</b>
                            <small className="gf-finance-description">
                              {row.description}
                            </small>
                            {expense?.isTest && (
                              <span className="gf-finance-test-badge">
                                Test entry
                              </span>
                            )}
                          </td>
                          <td>{row.method}</td>
                          <td
                            className={
                              row.kind === "income"
                                ? "gf-finance-income"
                                : "gf-finance-expense"
                            }
                          >
                            {row.kind === "income" ? "+" : "−"}
                            {money(row.amount)}
                          </td>
                          <td>
                            {expense ? (
                              <>
                                <ExpenseBill expenseId={expense.id} />
                                <TestEntryActions
                                  kind="expense"
                                  id={expense.id}
                                  entry={{
                                    label: `Expense #${expense.id}: ${expense.description}`,
                                    isTest: expense.isTest,
                                    canModify: expense.canModify,
                                    blockedReason: expense.blockedReason,
                                    data: {
                                      amount: expense.amount,
                                      spentOn: expense.spentOn,
                                      category: expense.category,
                                      description: expense.description,
                                      method: expense.method,
                                    },
                                  }}
                                  onChanged={refresh}
                                />
                              </>
                            ) : (
                              <button
                                className="gx-link"
                                onClick={() => setReceiptId(row.id)}
                              >
                                View receipt
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!visible.length && (
                <Empty>
                  {summary.ledger.length
                    ? "No records match this filter."
                    : "No income or expenses recorded for this month."}
                </Empty>
              )}
            </section>
          </>
        )
      )}
      {adding && (
        <AddExpense
          onClose={() => setAdding(false)}
          onSaved={date => {
            setMonth(date.slice(0, 7));
            setAdding(false);
          }}
        />
      )}
      {selected && (
        <Modal title="Payment receipt" onClose={() => setReceiptId(undefined)}>
          <div className="gx-receipt">
            <ReceiptText size={32} />
            <h3>{selected.receipt}</h3>
            <strong>{money(selected.amount)}</strong>
            <dl>
              <dt>Member</dt>
              <dd>{selected.memberName}</dd>
              <dt>Paid on · IST</dt>
              <dd>
                {dateLabel(istDay(selected.paidAt))} ·{" "}
                {istTime(selected.paidAt)}
              </dd>
              <dt>Payment method</dt>
              <dd>{selected.method}</dd>
              <dt>Note</dt>
              <dd>{selected.note || "—"}</dd>
            </dl>
            <p>From the existing Fees & Payments ledger.</p>
          </div>
        </Modal>
      )}
    </>
  );
}
