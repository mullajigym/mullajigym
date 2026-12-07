import { createContext, useContext, useState, type ReactNode } from "react";
import {
  Activity,
  Dumbbell,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import type { GymAccount } from "@shared/gym";
import { parseNfcPath } from "@shared/nfc-link";
import { Capacitor } from "@capacitor/core";
import "./nfc.css";
import { lockOfflineAttendance } from "../../../member-client/src/attendanceOffline";

const AuthContext = createContext<{
  account: GymAccount;
  logout: () => void;
} | null>(null);
export function useGymAccount() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Gym account provider is required.");
  return value;
}
export function GymGate({ children }: { children: ReactNode }) {
  const session = trpc.gym.session.useQuery(undefined, {
    retry: false,
    refetchInterval: 30_000,
  });
  const utils = trpc.useUtils();
  const cache = useQueryClient();
  const clearPersonalQueries = () =>
    cache.removeQueries({
      predicate: query => !JSON.stringify(query.queryKey).includes('"session"'),
    });
  const logout = trpc.gym.logout.useMutation({
    onSuccess: () => {
      lockOfflineAttendance();
      if (Capacitor.isNativePlatform())
        void import("../../../member-client/src/memberReminders")
          .then(m => m.syncMemberNotifications(null))
          .catch(() => {});
      utils.gym.session.setData(undefined, null);
      clearPersonalQueries();
    },
  });
  if (session.isLoading)
    return (
      <div className="gx-loading">
        <LoaderCircle className="gx-spin" /> Opening your gym…
      </div>
    );
  if (session.error)
    return (
      <div className="gx-loading">
        <strong>Couldn’t connect to the gym.</strong>
        <p>{session.error.message}</p>
        {session.error.data?.errorId && (
          <p className="gx-error-reference">
            Reference: {session.error.data.errorId}
          </p>
        )}
        <button className="gx-btn" onClick={() => session.refetch()}>
          Try again
        </button>
      </div>
    );
  if (!session.data)
    return (
      <Login
        onLogin={async () => {
          lockOfflineAttendance();
          clearPersonalQueries();
          await session.refetch();
        }}
      />
    );
  return (
    <AuthContext.Provider
      value={{ account: session.data, logout: () => logout.mutate() }}
    >
      {children}
    </AuthContext.Provider>
  );
}
function Login({ onLogin }: { onLogin: () => Promise<void> }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const preview = trpc.gym.previewInfo.useQuery();
  const signIn = trpc.gym.login.useMutation({ onSuccess: onLogin });
  const attendanceIntent = parseNfcPath(window.location.pathname);
  return (
    <main className="gx-login">
      <section className="gx-login-story">
        <a className="gx-logo" href="/">
          <Dumbbell />
          <span>
            Evolix <span>GymFlow</span>
          </span>
        </a>
        <div>
          <p className="gx-eyebrow">
            {preview.data?.gymName || "Mulla ji gym"}
          </p>
          <h1>
            Every visit.
            <br />
            Every rep.
            <br />
            <em>All together.</em>
          </h1>
          <p>
            Your gym’s daily rhythm, from the front desk to a new personal best.
          </p>
        </div>
        <div className="gx-login-features">
          <span>
            <Activity size={20} /> Attendance that adds up
          </span>
          <span>
            <Trophy size={20} /> Progress you can see
          </span>
          <span>
            <ShieldCheck size={20} /> A personal space for every member
          </span>
        </div>
      </section>
      <section className="gx-login-panel">
        <div className="gx-login-card">
          <div className="gx-login-lock">
            <LockKeyhole size={24} />
          </div>
          <h2>Welcome back.</h2>
          <p>Sign in to {preview.data?.gymName || "Mulla ji gym"}.</p>
          {attendanceIntent && (
            <div className="gx-nfc-login-intent" role="status">
              Sign in to confirm attendance.
              <small>
                Your attendance link will stay on this page. Signing in does not
                record a visit. Next, review your current visit and choose the
                available Check In or Check Out action.
              </small>
            </div>
          )}
          <form
            onSubmit={event => {
              event.preventDefault();
              signIn.mutate({ login, password });
            }}
          >
            <label className="gx-field">
              Login
              <input
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={login}
                onChange={event => setLogin(event.target.value)}
                placeholder="Your email or member login"
              />
            </label>
            <label className="gx-field">
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={event => setPassword(event.target.value)}
                placeholder="Enter your password"
              />
            </label>
            {signIn.error && (
              <p className="gx-error" role="alert">
                {signIn.error.message}
                {signIn.error.data?.errorId && (
                  <small className="gx-error-reference">
                    Reference: {signIn.error.data.errorId}
                  </small>
                )}
              </p>
            )}
            <button className="gx-btn gx-full" disabled={signIn.isPending}>
              {signIn.isPending ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <small className="gx-login-note">
            Your account determines which records you can access.
          </small>
          <EvolixCredit />
        </div>
      </section>
    </main>
  );
}
import { EvolixCredit } from "@shared/EvolixCredit";
