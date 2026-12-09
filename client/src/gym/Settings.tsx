import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { ErrorBox, fail, Intro, Loading, useRefresh } from "./common";
import { useGymAccount } from "./Auth";
import { NfcTagsSettings } from "./NfcTagsSettings";
import { AccountLinks } from "./AccountLinks";

export function Settings() {
  const data = trpc.gym.settings.useQuery();
  if (data.isLoading) return <Loading />;
  if (data.error) return <ErrorBox message={data.error.message} />;
  return (
    <>
      <Intro
        eyebrow="MAKE IT YOURS"
        title="Settings"
        description="One gym. One membership plan. Prices decided by you."
      />
      <SettingsForm
        key={
          data.data?.gymName +
          ":" +
          data.data?.joiningFee +
          ":" +
          data.data?.monthlyFee +
          ":" +
          data.data?.openDays
        }
        config={data.data!}
      />
      <NfcTagsSettings />
      <AccountLinks />
      <PasswordForm />
    </>
  );
}
function SettingsForm({
  config,
}: {
  config: {
    gymName: string;
    joiningFee: number | null;
    monthlyFee: number | null;
    openDays: string;
  };
}) {
  const [name, setName] = useState(config.gymName);
  const [joining, setJoining] = useState(
    config.joiningFee === null ? "" : String(config.joiningFee / 100)
  );
  const [monthly, setMonthly] = useState(
    config.monthlyFee === null ? "" : String(config.monthlyFee / 100)
  );
  const [openDays, setOpenDays] = useState(
    config.openDays.split(",").map(Number)
  );
  const refresh = useRefresh();
  const save = trpc.gym.saveSettings.useMutation({
    onError: fail,
    onSuccess: async () => {
      await refresh();
      toast.success(
        "Settings saved. Existing dues and receipts kept unchanged."
      );
    },
  });
  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        save.mutate({
          gymName: name,
          joiningFee: joining === "" ? null : Math.round(Number(joining) * 100),
          monthlyFee: monthly === "" ? null : Math.round(Number(monthly) * 100),
          openDays,
        });
      }}
    >
      <div className="gx-settings-grid">
        <section className="gx-panel gx-settings-card">
          <h2>Gym profile</h2>
          <label className="gx-field">
            Gym name
            <input
              required
              minLength={2}
              maxLength={160}
              value={name}
              onChange={event => setName(event.target.value)}
            />
          </label>
          <dl>
            <dt>Time zone</dt>
            <dd>Asia/Kolkata · IST</dd>
            <dt>Currency</dt>
            <dd>Indian rupee · ₹</dd>
            <dt>Membership plans</dt>
            <dd>One plan for this gym</dd>
          </dl>
        </section>
        <section className="gx-panel gx-settings-card">
          <h2>Membership fees</h2>
          <label className="gx-field">
            One-time joining fee (₹)
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              placeholder="Not configured"
              value={joining}
              onChange={event => setJoining(event.target.value)}
            />
          </label>
          <label className="gx-field">
            Monthly membership fee (₹)
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              placeholder="Not configured"
              value={monthly}
              onChange={event => setMonthly(event.target.value)}
            />
          </label>
          <p className="gx-note">
            First month included in the joining fee. Monthly fees start the
            following month on each member’s due-date setting. Blank means
            unset; 0 means free. Saving prices never rewrites existing dues or
            receipts.
          </p>
        </section>
        <section className="gx-panel gx-settings-card">
          <h2>Gym-open days</h2>
          <p>Used to calculate eligible days on the leaderboard.</p>
          <div className="gx-weekdays">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (day, index) => (
                <label key={day}>
                  <input
                    type="checkbox"
                    checked={openDays.includes(index)}
                    onChange={() =>
                      setOpenDays(
                        openDays.includes(index)
                          ? openDays.filter(d => d !== index)
                          : [...openDays, index]
                      )
                    }
                  />
                  {day}
                </label>
              )
            )}
          </div>
          {!openDays.length && (
            <p className="gx-error">Select at least one open day.</p>
          )}
        </section>
        <section className="gx-panel gx-settings-card">
          <h2>Access rules</h2>
          <dl>
            <dt>Administrator</dt>
            <dd>
              All gym and member records, including weight, workouts, and PRs.
            </dd>
            <dt>Member</dt>
            <dd>
              Own private fees and body-weight records; everyone’s attendance,
              exercise workouts, and PRs on the leaderboard.
            </dd>
            <dt>Front desk</dt>
            <dd>
              Member lookup, check-in/out, occupancy, and the shared
              attendance/workout/PR leaderboard. No private fee or body-weight
              access.
            </dd>
          </dl>
        </section>
      </div>
      <div className="gx-form-actions">
        <button
          className="gx-btn"
          disabled={save.isPending || !openDays.length}
        >
          {save.isPending ? "Saving…" : "Save settings"}
        </button>
      </div>
    </form>
  );
}
export function PasswordForm() {
  const { logout } = useGymAccount();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const save = trpc.gym.changePassword.useMutation({
    onError: fail,
    onSuccess: () => {
      toast.success("Password changed. Sign in again with your new password.");
      logout();
    },
  });
  return (
    <section className="gx-panel gx-settings-card gx-password">
      <h2>Account security</h2>
      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({ currentPassword, newPassword });
        }}
      >
        <div className="gx-form-grid">
          <label className="gx-field">
            Current password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={event => setCurrent(event.target.value)}
            />
          </label>
          <label className="gx-field">
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={event => setNew(event.target.value)}
            />
          </label>
        </div>
        <p className="gx-note">
          At least eight characters. Changing your password signs out existing
          sessions.
        </p>
        <button className="gx-btn gx-btn-light" disabled={save.isPending}>
          Change password
        </button>
      </form>
    </section>
  );
}
