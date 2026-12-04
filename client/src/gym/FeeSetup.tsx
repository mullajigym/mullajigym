import { useRef, useState } from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { money } from "@shared/gym";
import { fail, type Outputs, useRefresh } from "./common";
import "./fees.css";

export function FeeSetup({ config }: { config: Outputs["settings"] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [joining, setJoining] = useState(
    config.joiningFee === null ? "" : String(config.joiningFee / 100)
  );
  const [monthly, setMonthly] = useState(
    config.monthlyFee === null ? "" : String(config.monthlyFee / 100)
  );
  const [busy, setBusy] = useState(false);
  const save = trpc.gym.saveFees.useMutation();
  const generate = trpc.gym.generateDues.useMutation();
  const refresh = useRefresh();
  const hasAmounts = joining !== "" || monthly !== "";
  async function apply(prepare: boolean) {
    if (!formRef.current?.reportValidity()) return;
    setBusy(true);
    let saved = false;
    try {
      await save.mutateAsync({
        joiningFee: joining === "" ? null : Math.round(Number(joining) * 100),
        monthlyFee: monthly === "" ? null : Math.round(Number(monthly) * 100),
      });
      saved = true;
      if (prepare) await generate.mutateAsync();
      await refresh();
      toast.success(
        prepare
          ? "Fees saved and missing dues created. Existing bills kept unchanged."
          : "Fee amounts saved. Existing bills kept unchanged."
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save fees.";
      fail({
        message: saved
          ? `Fee amounts were saved, but dues could not be created: ${message}`
          : message,
      });
      if (saved) await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="gx-panel gf-fee-setup">
      <div className="gx-panel-heading">
        <div>
          <h2>
            <Settings2 size={21} />
            Set membership fees
          </h2>
          <p>
            The joining fee includes the first month. Monthly fees start the
            following month on each member’s due-date setting.
          </p>
        </div>
        <span className="gx-tag">ONE MEMBERSHIP PLAN</span>
      </div>
      <form
        ref={formRef}
        onSubmit={event => {
          event.preventDefault();
          void apply(hasAmounts);
        }}
      >
        <div className="gf-fee-fields">
          <label className="gx-field">
            Fixed joining fee (₹)
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              placeholder="Not set"
              value={joining}
              onChange={e => setJoining(e.target.value)}
              disabled={busy}
            />
            <small>Charged once per member. First month included.</small>
          </label>
          <label className="gx-field">
            Monthly fee (₹)
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              placeholder="Not set"
              value={monthly}
              onChange={e => setMonthly(e.target.value)}
              disabled={busy}
            />
            <small>
              Starts the month after joining, on the member’s due-date setting.
            </small>
          </label>
        </div>
        <p className="gf-fee-current">
          Saved amounts: joining{" "}
          <b>
            {config.joiningFee === null ? "Not set" : money(config.joiningFee)}
          </b>{" "}
          · monthly{" "}
          <b>
            {config.monthlyFee === null ? "Not set" : money(config.monthlyFee)}
          </b>
        </p>
        <div className="gf-fee-actions">
          <p>
            Blank means unset; 0 means free. Preparing dues creates missing
            charges through today. Previously billed dues and receipts keep
            their original amounts.
          </p>
          <div>
            <button
              type="button"
              className="gx-btn gx-btn-light"
              disabled={busy}
              onClick={() => void apply(false)}
            >
              Save amounts only
            </button>
            <button className="gx-btn" disabled={busy || !hasAmounts}>
              {busy ? "Saving…" : "Save fees & prepare dues"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
