import { useCallback, useEffect, useState } from "react";
import {
  House,
  Dumbbell,
  Utensils,
  Shield,
  Settings,
  LogOut,
  Leaf,
  ShieldCheck,
  Eye,
  EyeOff,
  ArrowUpRight,
  Check,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import { api, setCsrf, clubRecordsHref, type State } from "./api.ts";
import { Context } from "./context.tsx";
import { type Data, type Item, localDay } from "../shared/domain.ts";
import { Button } from "./components.tsx";
import FloatingPartner from "./FloatingPartner.tsx";
import {
  quickSignIn,
  restoreSignIn,
  passwordSignIn,
  markSignedOut,
} from "./quickAuth.ts";
import NativeSignInSetup from "./NativeSignInSetup";
import { connectionUnavailable } from "../../shared/connectivity";
import {
  useMemberReminders,
  syncMemberNotifications,
} from "./memberReminders.ts";
import { NutritionPage, RecipesPage } from "./pages/ActivityPages.tsx";
import { MemberProgress } from "./pages/MemberPages.tsx";
import GymPage from "./pages/GymPage.tsx";
import {
  ClubSetup,
  ClubHome,
  ClubHub,
  ClubProfile,
  ClubDesk,
  FeesPage,
  AttendancePage,
  LeaderboardPage,
  TagConfirmation,
} from "./pages/ClubPages.tsx";
import { parseNfcPath } from "../shared/gymflow/nfc-link.ts";
import { attendanceAppLink } from "../../shared/attendance-app-link";
import { EvolixCredit } from "../../shared/EvolixCredit";
import { ReminderSettings, DailyTargets } from "./MemberGoals.tsx";
import AttendanceControls from "./AttendanceControls.tsx";
import {
  rememberAttendance,
  resumeAttendance,
  lockOfflineAttendance,
  syncAttendance,
  type AttendanceCache,
  attendanceAccountId,
} from "./attendanceOffline.ts";
const nav = [
  { id: "home", label: "Home", icon: House },
  { id: "gym", label: "Train", icon: Dumbbell },
  { id: "nutrition", label: "Fuel", icon: Utensils },
  { id: "club", label: "Club", icon: Shield },
];
function initialRoute() {
  const hash = location.hash.slice(2);
  if (hash) return hash;
  const intent = parseNfcPath(location.pathname);
  return intent ? "attendance-tap/" + intent.key : "home";
}
export default function App() {
  const [offerQuickSetup, setOfferQuickSetup] = useState(false);
  const finishQuickSetup = useCallback(() => setOfferQuickSetup(false), []);
  const [offlineAttendance, setOfflineAttendance] =
    useState<AttendanceCache | null>(null);
  const [user, setUser] = useState<Data | null>(null),
    [checked, setChecked] = useState(false),
    [state, setState] = useState<State | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState("");
  const [route, setRoute] = useState(initialRoute),
    [catalog, setCatalog] = useState({
      exercises: [] as Data[],
      recipes: {} as Data,
    });
  useMemberReminders(state);
  useEffect(() => {
    const expire = () => {
      lockOfflineAttendance();
      setOfflineAttendance(null);
      setCsrf("");
      setUser(null);
      setState(null);
      void syncMemberNotifications(null);
    };
    addEventListener("mullaji-session-ended", expire);
    return () => removeEventListener("mullaji-session-ended", expire);
  }, []);
  useEffect(() => {
    const change = () => {
      setRoute(location.hash.slice(2) || "home");
      scrollTo(0, 0);
    };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const open = ({ url }: { url: string }) => {
      try {
        const allowed = [
          location.origin,
          import.meta.env.VITE_API_ORIGIN,
          import.meta.env.VITE_APP_ORIGIN,
        ].filter(Boolean);
        const intent = attendanceAppLink(url, allowed);
        if (intent) location.hash = "#/attendance-tap/" + intent.key;
      } catch {
        /* Ignore unrecognised external URLs. */
      }
    };
    const subscription = NativeApp.addListener("appUrlOpen", open);
    void NativeApp.getLaunchUrl()
      .then(value => {
        if (value) open(value);
      })
      .catch(() => {});
    return () => {
      void subscription.then(handle => handle.remove());
    };
  }, []);
  const refresh = useCallback(async () => {
    try {
      const next = await api("/state");
      setState(next);
      if (user)
        await rememberAttendance(
          user,
          next.club.visits,
          !!next.club.membership.active
        ).catch(() => {
          setToast(
            "Offline attendance storage is unavailable on this device. Connect before recording attendance."
          );
        });
      setError("");
    } catch (e) {
      setError((e as Error).message);
      throw e;
    }
  }, [user]);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const opening =
      navigator.onLine === false
        ? resumeAttendance().then(offlineAttendance => {
            if (!offlineAttendance)
              throw new Error(
                "Connect once to prepare offline attendance, or use an enrolled fingerprint on this phone."
              );
            return { offlineAttendance };
          })
        : restoreSignIn();
    void opening
      .then(data => {
        if (data.offlineAttendance) {
          setOfflineAttendance(data.offlineAttendance);
          return;
        }
        if (!data.user.hasMemberProfile && data.user.role !== "member")
          lockOfflineAttendance();
        setCsrf(data.csrf);
        setUser(data.user);
        if (data.quickSignInWarning) setToast(data.quickSignInWarning);
      })
      .catch(async error => {
        if (connectionUnavailable(error))
          setOfflineAttendance(await resumeAttendance().catch(() => null));
      })
      .finally(() => setChecked(true));
  }, []);
  useEffect(() => {
    if (user && (!user.role || user.role === "member" || user.hasMemberProfile))
      void refresh()
        .then(() => syncAttendance(api, setCsrf))
        .then(refresh)
        .catch(() => {});
  }, [user, refresh]);
  useEffect(() => {
    if (!user && !offlineAttendance) return;
    const upload = (restoreNative = false) => {
      if (navigator.onLine === false) return;
      void (
        restoreNative && Capacitor.isNativePlatform()
          ? restoreSignIn()
          : api("/auth/me")
      )
        .then(async auth => {
          if (auth.offlineAttendance) {
            setOfflineAttendance(auth.offlineAttendance);
            return;
          }
          setCsrf(auth.csrf);
          if (
            offlineAttendance &&
            attendanceAccountId(auth.user) !==
              attendanceAccountId(offlineAttendance.user)
          )
            throw new Error(
              "Sign in with the account that recorded your offline attendance."
            );
          await syncAttendance(api, setCsrf);
          setOfflineAttendance(null);
          setUser(previous =>
            previous?.id === auth.user.id ? previous : auth.user
          );
          if (user) await refresh();
        })
        .catch(() => {});
    };
    const uploadOnline = () => upload(true);
    addEventListener("online", uploadOnline);
    const retry = setInterval(() => upload(), 30000);
    const listener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) upload(true);
        })
      : null;
    return () => {
      removeEventListener("online", uploadOnline);
      clearInterval(retry);
      if (listener) void listener.then(handle => handle.remove());
    };
  }, [user, refresh, offlineAttendance]);
  useEffect(() => {
    if (
      user?.role &&
      user.role !== "member" &&
      !user.hasMemberProfile &&
      !offerQuickSetup
    )
      location.replace(clubRecordsHref);
  }, [user, offerQuickSetup]);
  useEffect(() => {
    if (
      !Capacitor.isNativePlatform() ||
      !user ||
      (user.role && user.role !== "member" && !user.hasMemberProfile)
    )
      return;
    const listener = NativeApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void refresh().catch(() => {});
    });
    return () => {
      void listener.then(handle => handle.remove());
    };
  }, [user, refresh]);
  useEffect(() => {
    if (!user) return;
    const name = route.split("/")[0],
      key =
        name === "gym" ? "exercises" : name === "recipes" ? "recipes" : null;
    if (
      !key ||
      (key === "exercises" && catalog.exercises.length) ||
      (key === "recipes" && catalog.recipes.recipes?.length)
    )
      return;
    let current = true;
    void fetch("/assets/" + key + ".json")
      .then(r => {
        if (!r.ok) throw new Error("Reference catalog unavailable.");
        return r.json();
      })
      .then(value => {
        if (current) setCatalog(previous => ({ ...previous, [key]: value }));
      })
      .catch(() => {
        if (current)
          setError("Reference catalog unavailable. Reload to try again.");
      });
    return () => {
      current = false;
    };
  }, [user, route, catalog]);
  useEffect(() => {
    if (!user) return;
    const focus = () => void refresh().catch(() => {});
    addEventListener("focus", focus);
    return () => removeEventListener("focus", focus);
  }, [user, refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  async function run(
    action: () => Promise<any>,
    message = "Saved. Your club records are up to date."
  ) {
    if (busy) throw new Error("A save is already in progress.");
    setBusy(true);
    try {
      await action();
      await refresh();
      setToast(message);
    } catch (e) {
      setToast((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const create = (type: string, data: Data) =>
    run(() =>
      api("/items/" + type, "POST", {
        data,
        idempotencyKey: crypto.randomUUID(),
      })
    );
  const update = (item: Item, data: Data) =>
    run(() =>
      api("/items/" + item.id, "PATCH", { version: item.version, data })
    );
  const remove = (id: string) => run(() => api("/items/" + id, "DELETE"));
  const act = (id: string, action: string) =>
    run(
      () => api("/actions/" + id, "POST", { action }),
      action === "complete"
        ? "Workout confirmed from your saved sets."
        : "Saved."
    );
  const profile = (data: Data) => run(() => api("/profile", "PUT", data));
  async function logout() {
    await api("/auth/logout", "POST", {});
    markSignedOut();
    lockOfflineAttendance();
    void syncMemberNotifications(null);
    setCsrf("");
    setUser(null);
    setState(null);
    location.hash = "#/home";
  }
  if (!checked)
    return (
      <div className="loading-screen">
        <Leaf />
        <p>Opening your club…</p>
        <EvolixCredit />
      </div>
    );
  if (offlineAttendance)
    return (
      <div className="app-shell club-shell">
        <main id="main">
          <header className="heading">
            <div>
              <p className="eyebrow">MULLAJI GYM</p>
              <h1>Your attendance</h1>
              <p className="muted">
                Offline · {offlineAttendance.user.displayName}
              </p>
            </div>
          </header>
          <AttendanceControls
            offline
            tagKey={
              route.startsWith("attendance-tap/")
                ? route.split("/")[1]
                : undefined
            }
            refresh={async () => {
              await syncAttendance(api, setCsrf);
              const auth = await api("/auth/me");
              setCsrf(auth.csrf);
              setOfflineAttendance(null);
              setUser(auth.user);
            }}
            notify={setToast}
          />
          <p className="note">
            Offline access resumes a recent signed-in session for attendance
            only. Reconnect to use workouts, fees and your full dashboard.
            Upload resumes when the app is open or returns to the foreground.
          </p>
          <Button
            secondary
            onClick={() => {
              lockOfflineAttendance();
              setOfflineAttendance(null);
            }}
          >
            Lock and sign in
          </Button>
          <footer className="page-footer">
            <EvolixCredit />
          </footer>
          {toast && (
            <p role="status" className="toast">
              {toast}
            </p>
          )}
        </main>
      </div>
    );
  if (!user)
    return (
      <Auth
        onSignedIn={(data, fromPassword) => {
          if (data.offlineAttendance) {
            setOfflineAttendance(data.offlineAttendance);
            return;
          }
          lockOfflineAttendance();
          setCsrf(data.csrf);
          setUser(data.user);
          if (data.quickSignInWarning) setToast(data.quickSignInWarning);
          setOfferQuickSetup(!!fromPassword && Capacitor.isNativePlatform());
        }}
      />
    );
  if (offerQuickSetup) return <NativeSignInSetup onDone={finishQuickSetup} />;
  if (user.role && user.role !== "member" && !user.hasMemberProfile) {
    return (
      <div className="loading-screen">
        <p>Opening your club workspace…</p>
        <EvolixCredit />
      </div>
    );
  }
  if (!state)
    return (
      <div className="loading-screen">
        <p>{error || "Loading your account…"}</p>
        {error && <Button onClick={() => void refresh()}>Retry</Button>}
        <EvolixCredit />
      </div>
    );
  const page = route.split("/")[0],
    staff = state.club?.role && state.club.role !== "member",
    today = localDay(new Date(), state.profile.timezone);
  const ctx = {
    state,
    busy,
    today,
    route,
    catalog,
    refresh,
    create,
    update,
    remove,
    act,
    profile,
    notify: setToast,
    logout,
  };
  let content;
  if (
    page === "attendance-tap" &&
    /^[a-f0-9]{64}$/.test(route.split("/")[1] || "")
  )
    content = <TagConfirmation tagKey={route.split("/")[1]} />;
  else if (
    staff &&
    [
      "home",
      "member-profile",
      "progress",
      "attendance",
      "fees",
      "gym",
      "nutrition",
    ].includes(page)
  )
    content = <ClubDesk />;
  else if (page === "attendance") content = <AttendancePage />;
  else if (
    !staff &&
    (!state.member ||
      !state.member.trainingPlan ||
      (!state.member.goalKg &&
        ["home", "gym", "member-profile"].includes(page)))
  )
    content = <ClubSetup />;
  else
    switch (page) {
      case "reminders":
        content = (
          <>
            <DailyTargets />
            <ReminderSettings />
          </>
        );
        break;
      case "gym":
        content = <GymPage />;
        break;
      case "nutrition":
        content = <NutritionPage />;
        break;
      case "recipes":
        content = <RecipesPage />;
        break;
      case "progress":
        content = <MemberProgress />;
        break;
      case "member-profile":
        content = <ClubProfile />;
        break;
      case "attendance":
        content = <AttendancePage />;
        break;
      case "fees":
        content = <FeesPage />;
        break;
      case "leaderboard":
        content = <LeaderboardPage />;
        break;
      case "manage":
        content = <ClubDesk />;
        break;
      case "club":
      case "settings":
        content = <ClubHub />;
        break;
      default:
        content = staff ? <ClubDesk /> : <ClubHome />;
    }
  const menu = staff ? nav.filter(n => ["home", "club"].includes(n.id)) : nav;
  const active = ["home", "gym", "nutrition"].includes(page) ? page : "club";
  return (
    <Context.Provider value={ctx}>
      <div className="app-shell club-shell">
        <aside className="sidebar">
          <a className="brand" href="#/home">
            Mullaji Gym
          </a>
          <p className="sidebar-label">MEMBERS CLUB</p>
          <nav aria-label="Main navigation">
            {menu.map(n => (
              <a
                key={n.id}
                href={"#/" + n.id}
                className={active === n.id ? "active" : ""}
              >
                <n.icon size={20} />
                {n.label}
              </a>
            ))}
          </nav>
          <div className="sidebar-bottom">
            {user.role !== "member" && user.hasMemberProfile && (
              <a href={clubRecordsHref}>My staff workspace</a>
            )}
            <a href="#/club">
              <Shield size={18} />
              Membership & account
            </a>
            {staff && <a href="#/manage">Club desk</a>}
            <button onClick={() => void logout()}>
              <LogOut size={18} />
              Sign out
            </button>
          </div>
        </aside>
        <main id="main">
          <div className="mobile-top">
            <a className="brand" href="#/home">
              Mullaji Gym
            </a>
            <a className="icon-button" href="#/club" aria-label="Club account">
              <Settings size={21} />
            </a>
            <button
              className="icon-button"
              aria-label="Sign out of this account"
              onClick={() => void logout()}
            >
              <LogOut size={20} />
            </button>
          </div>
          {user.role !== "member" && user.hasMemberProfile && (
            <a className="button secondary" href={clubRecordsHref}>
              My staff workspace
            </a>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {content}
          <footer className="page-footer">
            <EvolixCredit />
          </footer>
        </main>
        {state.member && state.profile.mori && !staff && (
          <FloatingPartner state={state} feedback={toast} />
        )}
        <nav className="bottom-nav" aria-label="Mobile navigation">
          {menu.map(n => (
            <a
              key={n.id}
              href={"#/" + n.id}
              className={active === n.id ? "active" : ""}
              aria-current={active === n.id ? "page" : undefined}
            >
              <n.icon size={21} />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
        {toast && (
          <div className="toast" role="status">
            <Check size={18} />
            {toast}
          </div>
        )}
      </div>
    </Context.Provider>
  );
}

function Auth({
  onSignedIn,
}: {
  onSignedIn: (data: Data, fromPassword?: boolean) => void;
}) {
  const [rememberDevice, setRememberDevice] = useState(true);
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const attendanceIntent =
    !!parseNfcPath(location.pathname) ||
    location.hash.startsWith("#/attendance-tap/");
  return (
    <div className="auth-shell mullaji-login">
      <section
        className="auth-art"
        aria-label="Mullaji Gym members club poster"
      >
        <img
          className="auth-poster"
          src="/assets/brand/mullaji-login-background-v2.png"
          alt="Mullaji Gym training-space background"
        />
      </section>
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <a className="auth-wordmark" href="#/home">
            <Dumbbell size={25} />
            <span>
              Mullaji Gym<small>MEMBERS CLUB</small>
            </span>
          </a>
          <div className="auth-heading">
            <p className="eyebrow">MEMBER ACCESS</p>
            <h1>Welcome back.</h1>
            <p className="muted">Sign in to your Mullaji Gym club.</p>
          </div>
          {attendanceIntent && (
            <p className="auth-attendance-intent" role="status">
              Sign in to confirm attendance. Your visit is saved only after you
              confirm Check In or Check Out.
            </p>
          )}
          <form
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                onSignedIn(
                  await passwordSignIn(username, password, rememberDevice),
                  true
                );
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              <span>Username</span>
              <input
                name="username"
                required
                minLength={1}
                maxLength={190}
                value={username}
                onChange={e => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Your email or member login"
              />
            </label>
            <div className="auth-password-field">
              <label htmlFor="member-password">Password</label>
              <div className="auth-password">
                <input
                  id="member-password"
                  name="password"
                  required
                  minLength={1}
                  maxLength={128}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            {Capacitor.isNativePlatform() && (
              <label className="remember-phone">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={e => setRememberDevice(e.target.checked)}
                />
                <span>Keep me signed in on this phone for 30 days</span>
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button full" disabled={busy}>
              {busy ? "Signing in..." : "Sign in"}
              <ArrowUpRight size={17} />
            </button>
          </form>
          <div className="auth-divider">
            <span>or</span>
          </div>
          {navigator.onLine === false && (
            <p className="note">
              First sign-in needs internet. In the Android app, an enrolled
              fingerprint can unlock saved attendance.
            </p>
          )}
          <button
            className="button secondary full"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError("");
              void quickSignIn()
                .then(onSignedIn)
                .catch(e => setError(e.message))
                .finally(() => setBusy(false));
            }}
          >
            Use fingerprint or passkey
          </button>
          <p className="auth-access-help">
            Need a member login? Contact the club owner.
          </p>
          <p className="auth-privacy">
            <ShieldCheck size={16} />
            Your membership and progress stay private.
          </p>
          <p className="auth-access-help">
            Use your existing Mullaji Gym member login.
          </p>
          <EvolixCredit />
        </div>
      </section>
    </div>
  );
}
