import { WeightGoalCard } from "../MemberGoals.tsx";
import type { Data } from "../../shared/domain.ts";
import {
  enableQuickSignIn,
  forgetQuickSignIn,
  localQuickSignInAvailable,
} from "../quickAuth.ts";
import { useState, useEffect } from "react";
import { ArrowUpRight, Fingerprint } from "lucide-react";
import { useApp } from "../context.tsx";
import { api } from "../api.ts";
import { memberSummary, bmi, bmiLabel } from "../../shared/member.ts";
import { Card, Heading, PageLink, Button } from "../components.tsx";
const goalNames = { BULK: "Build muscle", LEAN: "Get lean", FIT: "Stay fit" };
export function MemberProgress() {
  const ctx = useApp(),
    m = ctx.state.member!;
  const s = memberSummary(m, ctx.state.items, ctx.today);
  const [kg, setKg] = useState(s.kg),
    [cm, setCm] = useState(s.cm),
    [error, setError] = useState("");
  return (
    <>
      <Heading
        title="Your progress. Your pace."
        subtitle="WEEKLY MEASUREMENTS · YOUR PERSONAL TREND"
      />
      <WeightGoalCard />
      <div className="two-columns">
        <Card>
          <h2>
            {s.checkInDue
              ? "Your weekly check-in is due"
              : "Keep your measurements current"}
          </h2>
          <form
            onSubmit={e => {
              e.preventDefault();
              void api("/member/measurement", "POST", { kg, heightCm: cm })
                .then(ctx.refresh)
                .then(() =>
                  ctx.notify(
                    "Weekly measurements saved. Your targets and BMI are updated."
                  )
                )
                .catch(e => setError(e.message));
            }}
          >
            <div className="form-grid">
              <label>
                <span>Check-in weight (kg)</span>
                <input
                  type="number"
                  min={30}
                  max={300}
                  step={0.1}
                  required
                  value={kg}
                  onChange={e => setKg(Number(e.target.value))}
                />
              </label>
              <label>
                <span>Check-in height (cm)</span>
                <input
                  type="number"
                  min={120}
                  max={230}
                  step={0.1}
                  required
                  value={cm}
                  onChange={e => setCm(Number(e.target.value))}
                />
              </label>
            </div>
            <p className="note">
              Height is prefilled for convenience; confirm it rather than
              expecting it to change weekly. Saving again this week corrects
              that week’s entry.
            </p>
            <button className="button">Save weekly check-in</button>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </form>
        </Card>
        <Card>
          <p className="eyebrow">CURRENT BMI</p>
          <p className="member-bmi-number">{bmi(kg, cm)}</p>
          <p className="muted">{bmiLabel(bmi(kg, cm), m.age)}</p>
          <p className="note">
            Preview from the fields; history changes only after saving. BMI is a
            screening measure, not body-fat percentage. Muscle and individual
            circumstances matter.
          </p>
          <a
            href="https://www.cdc.gov/bmi/adult-calculator/index.html"
            target="_blank"
            rel="noreferrer"
          >
            About BMI <ArrowUpRight size={14} />
          </a>
        </Card>
      </div>
      <Card>
        <div className="row between">
          <h2>Your measurement history</h2>
          <span className="badge">
            {goalNames[m.goal as keyof typeof goalNames]}
          </span>
        </div>
        <div className="measurement-history">
          {s.measurements.map((i, n) => (
            <div className="measurement-row" key={i.id}>
              <span>
                <strong>{i.data.date}</strong>
                <small>
                  {n === 0 ? "Latest saved check-in" : "Earlier check-in"}
                </small>
              </span>
              <strong>{i.data.kg} kg</strong>
              <span>{i.data.heightCm} cm</span>
              <span>BMI {bmi(i.data.kg, i.data.heightCm)}</span>
            </div>
          ))}
        </div>
        <p className="note">
          {s.measurements.length < 2
            ? "Your trend appears after a later week’s check-in."
            : `Change from first saved check-in: ${(s.kg - s.measurements.at(-1)!.data.kg).toFixed(1)} kg. This is a measurement trend, not a body-fat estimate.`}
        </p>
        <PageLink to="gym/progress">
          Exercise progress & personal records
        </PageLink>
      </Card>
      <Card>
        <h2>How targets are estimated</h2>
        <p className="muted">
          Club protein suggestions use 1.6 g/kg for Fit/Bulk and 1.8 g/kg for
          Lean, rounded to 5 g. These are starting targets within the ISSN
          exercising-adult range, not measurements of individual need. Calories
          use Mifflin–St Jeor with your selected activity factor, then an app
          starting adjustment of +200 kcal for Bulk or −250 for Lean. Lean does
          not create a deficit below BMI 18.5. Personal targets override
          estimates.
        </p>
        <p className="note">
          Club drinks tracking starts at 3.0 L for the male equation input, 2.2
          L for female and 2.5 L if unspecified. Total water guidance also
          includes water in food. This is an app starting estimate, not a
          total-fluid prescription; food, climate, training and health change
          individual needs. Adjust with your coach. Calorie estimates are
          unavailable for unspecified equation input or age under 20.
        </p>
        <div className="actions">
          <a
            href="https://doi.org/10.1186/s12970-017-0177-8"
            target="_blank"
            rel="noreferrer"
          >
            Protein guidance
          </a>
          <a
            href="https://pubmed.ncbi.nlm.nih.gov/2305711/"
            target="_blank"
            rel="noreferrer"
          >
            Energy equation
          </a>
          <PageLink to="member-profile">Adjust my targets</PageLink>
        </div>
      </Card>
    </>
  );
}

export function QuickSignInCard() {
  const [status, setStatus] = useState<Data | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [dismissed, setDismissed] = useState(false);
  const refreshSecurity = () =>
    Promise.all([api("/security"), localQuickSignInAvailable()]).then(
      ([value, localDevice]) => ({ ...value, localDevice })
    );
  useEffect(() => {
    void refreshSecurity()
      .then(setStatus)
      .catch(() => {});
  }, []);
  const enrolled = status?.localDevice ?? !!status?.passkeys;
  return (
    <Card className="quick-signin-card">
      <Fingerprint size={23} />
      <div>
        <h2>
          {enrolled
            ? "Your next sign-in is simpler."
            : "Make this your secure return."}
        </h2>
        <p className="muted">
          {enrolled
            ? "Quick sign-in is enabled. Your device verifies you; no fingerprint image is stored here."
            : "Use fingerprint, face or device PIN through a passkey, or biometric-protected sign-in in the native app. Password sign-in stays available."}
        </p>
        {!dismissed && (
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError("");
                void (enrolled ? forgetQuickSignIn() : enableQuickSignIn())
                  .then(refreshSecurity)
                  .then(setStatus)
                  .catch(e => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              {enrolled
                ? "Remove quick sign-in"
                : "Enable secure quick sign-in"}
            </Button>
            {!enrolled && (
              <Button secondary onClick={() => setDismissed(true)}>
                Not now
              </Button>
            )}
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
