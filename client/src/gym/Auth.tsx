import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Activity,
  Dumbbell,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Trophy,
  Fingerprint,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import type { GymAccount } from "@shared/gym";
import { parseNfcPath } from "@shared/nfc-link";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import "./nfc.css";
import {
  lockOfflineAttendance,
  rememberAttendance,
  resumeAttendance,
  denyOfflineAttendance,
} from "../../../member-client/src/attendanceOffline";
import { api } from "../../../member-client/src/api";
import {
  markSignedOut,
  passwordSignIn,
  quickSignIn,
  restoreSignIn,
} from "../../../member-client/src/quickAuth";
import NativeSignInSetup from "../../../member-client/src/NativeSignInSetup";
import { connectionUnavailable } from "@shared/connectivity";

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
  const [offerSetup, setOfferSetup] = useState(false);
  const finishSetup = useCallback(() => setOfferSetup(false), []);
  const restoring = useRef(false);
  const attempted = useRef(false);
  const session = trpc.gym.session.useQuery(undefined, {
    retry: false,
    refetchInterval: 30_000,
  });
  const utils = trpc.useUtils();
  const cache = useQueryClient();
  useEffect(() => {
    if (!Capacitor.isNativePlatform() && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    if (
      navigator.onLine === false ||
      (session.error &&
        connectionUnavailable({ status: session.error.data?.httpStatus }))
    )
      void resumeAttendance()
        .then(value => {
          if (value) location.replace("/#/attendance");
        })
        .catch(() => {});
  }, [session.error]);
  useEffect(() => {
    const account = session.data;
    if (!account || account.role === "member") return;
    if (!account.hasMemberProfile) {
      denyOfflineAttendance(String(account.id));
      return;
    }
    void api("/state")
      .then(state =>
        rememberAttendance(
          {
            ...account,
            id: String(account.id),
            displayName: account.name,
            fitnessAccountId: String(account.fitnessAccountId || account.id),
          },
          state.club.visits,
          !!state.club.membership.active
        )
      )
      .catch(() => {});
  }, [
    session.data?.id,
    session.data?.fitnessAccountId,
    session.data?.hasMemberProfile,
    session.data?.name,
    session.data?.role,
  ]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const restore = async () => {
      if (restoring.current) return;
      restoring.current = true;
      try {
        const restored = await restoreSignIn();
        if (restored.offlineAttendance) {
          location.replace("/#/attendance");
          return;
        }
        await utils.gym.session.invalidate();
      } catch {
        /* Keep the password and manual fingerprint options available. */
      } finally {
        restoring.current = false;
      }
    };
    if (!session.isLoading && !session.data && !attempted.current) {
      attempted.current = true;
      void restore();
    }
    const listener = NativeApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void restore();
    });
    return () => {
      void listener.then(handle => handle.remove());
    };
  }, [session.isLoading, session.data, utils]);
  const clearPersonalQueries = () =>
    cache.removeQueries({
      predicate: query => !JSON.stringify(query.queryKey).includes('"session"'),
    });
  const logout = trpc.gym.logout.useMutation({
    onSuccess: () => {
      markSignedOut();
      lockOfflineAttendance();
      if (Capacitor.isNativePlatform())
        void import("../../../member-client/src/memberReminders")
          .then(m => m.syncMemberNotifications(null))
          .catch(() => {});
      utils.gym.session.setData(undefined, null);
      clearPersonalQueries();
    },
  });
  if (offerSetup) return <NativeSignInSetup onDone={finishSetup} />;
  if (session.isLoading)
    return (
      <div className="gx-loading">
        <LoaderCircle className="gx-spin" /> Opening your gym…
        <EvolixCredit />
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
        <EvolixCredit />
      </div>
    );
  if (!session.data)
    return (
      <Login
        onLogin={async fromPassword => {
          lockOfflineAttendance();
          clearPersonalQueries();
          if (fromPassword && Capacitor.isNativePlatform()) setOfferSetup(true);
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
function Login({
  onLogin,
}: {
  onLogin: (fromPassword?: boolean) => Promise<void>;
}) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const preview = trpc.gym.previewInfo.useQuery();
  const [nativeBusy, setNativeBusy] = useState(false),
    [nativeError, setNativeError] = useState(""),
    [remember, setRemember] = useState(true);
  const native = Capacitor.isNativePlatform();
  const signIn = trpc.gym.login.useMutation({
    onSuccess: () => onLogin(false),
  });
  const nativeSignIn = async (passwordLogin: boolean) => {
    setNativeBusy(true);
    setNativeError("");
    try {
      if (passwordLogin) await passwordSignIn(login, password, remember);
      else {
        const restored = await quickSignIn();
        if (restored.offlineAttendance) {
          location.replace("/#/attendance");
          return;
        }
      }
      await onLogin(passwordLogin);
    } catch (error) {
      setNativeError((error as Error).message);
    } finally {
      setNativeBusy(false);
    }
  };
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
              if (native) void nativeSignIn(true);
              else signIn.mutate({ login, password });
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
            {native && (
              <label className="gx-remember-phone">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={e => setRemember(e.target.checked)}
                />
                Keep me signed in on this phone for 30 days
              </label>
            )}
            {nativeError && (
              <p className="gx-error" role="alert">
                {nativeError}
              </p>
            )}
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
            <button
              className="gx-btn gx-full"
              disabled={signIn.isPending || nativeBusy}
            >
              {signIn.isPending || nativeBusy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          {native && (
            <button
              type="button"
              className="gx-btn gx-full gx-quick-signin"
              disabled={nativeBusy}
              onClick={() => void nativeSignIn(false)}
            >
              <Fingerprint size={18} />
              Use fingerprint
            </button>
          )}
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
