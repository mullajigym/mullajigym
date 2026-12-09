import { useEffect, useRef, useState } from "react";
import {
  Activity,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  CreditCard,
  Dumbbell,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useGymAccount } from "@/gym/Auth";
import { GymWorkspace } from "@/gym/Workspace";
import { roleLabel, type GymRole } from "@shared/gym";

const navItems = {
  admin: [
    { label: "Overview", icon: LayoutDashboard },
    { label: "Members", icon: Users },
    { label: "Fees & payments", icon: CreditCard },
    { label: "Attendance", icon: Activity },
    { label: "Training & progress", icon: Dumbbell },
    { label: "Leaderboard", icon: TrendingUp },
    { label: "Income & expenses", icon: Wallet },
    { label: "Reports", icon: FileText },
    { label: "Settings", icon: Settings },
  ],
  frontdesk: [
    { label: "Check-in desk", icon: LayoutDashboard },
    { label: "Member search", icon: Search },
    { label: "Currently in gym", icon: Activity },
    { label: "Leaderboard", icon: TrendingUp },
  ],
  member: [
    { label: "My dashboard", icon: LayoutDashboard },
    { label: "My attendance", icon: CalendarDays },
    { label: "My fees", icon: CreditCard },
    { label: "My progress", icon: TrendingUp },
    { label: "My workouts", icon: Dumbbell },
    { label: "Weekly reports", icon: FileText },
    { label: "Leaderboard", icon: TrendingUp },
    { label: "My profile", icon: UserRound },
  ],
} satisfies Record<GymRole, { label: string; icon: typeof Activity }[]>;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase();

export default function HomePage() {
  const { account, logout } = useGymAccount();
  const shell = trpc.gym.shell.useQuery(undefined, { refetchInterval: 15000 });
  const [activeNav, setActiveNav] = useState<string>(
    navItems[account.role][0].label
  );
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isPhone, setIsPhone] = useState(
    () => window.matchMedia("(max-width: 700px)").matches
  );
  const drawer = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const change = () => {
      setIsPhone(media.matches);
      if (!media.matches) setMobileMenu(false);
    };
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (!mobileMenu || !isPhone) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer.current
      ?.querySelector<HTMLButtonElement>(".gf-sidebar-close")
      ?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenu(false);
      if (event.key !== "Tab") return;
      const controls = [
        ...(drawer.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)"
        ) || []),
      ].filter(control => control.offsetParent !== null);
      const first = controls[0],
        last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", key);
      menuButton.current?.focus();
    };
  }, [isPhone, mobileMenu]);
  const gymName = shell.data?.gymName || "Mulla ji gym";
  const inside = shell.data?.inside || 0;
  const navigation = navItems[account.role];
  const navigate = (label: string) => {
    setActiveNav(label);
    setMobileMenu(false);
    if (isPhone) window.scrollTo({ top: 0 });
  };

  return (
    <div
      className={`gf-app ${mobileMenu ? "gf-menu-open" : ""} ${sidebarCollapsed ? "gf-sidebar-collapsed" : ""}`}
    >
      {mobileMenu && (
        <button
          className="gf-mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileMenu(false)}
        />
      )}
      <aside
        ref={drawer}
        id="gym-navigation"
        className="gf-sidebar"
        role={isPhone ? "dialog" : undefined}
        aria-label="Workspace navigation"
        aria-modal={isPhone && mobileMenu ? true : undefined}
        aria-hidden={isPhone && !mobileMenu ? true : undefined}
        inert={isPhone && !mobileMenu}
      >
        <div className="gf-brand">
          <span className="gf-brand-symbol">
            <i />
            <i />
          </span>
          <span className="gf-brand-word">
            Evolix <span>GymFlow</span>
            <small>OPERATING SYSTEM</small>
          </span>
          <button
            className="gf-sidebar-collapse"
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setSidebarCollapsed(current => !current)}
          >
            <ChevronLeft
              size={15}
              className={sidebarCollapsed ? "gf-collapse-flipped" : ""}
            />
          </button>
          <button
            className="gf-sidebar-close"
            aria-label="Close menu"
            onClick={() => setMobileMenu(false)}
          >
            <X size={22} />
          </button>
        </div>
        <div className="gf-gym-switch">
          <span className="gf-gym-badge">{initials(gymName)}</span>
          <span>
            <b>{gymName}</b>
            <small>Your gym · India · IST</small>
          </span>
          <ChevronDown size={14} />
        </div>
        <div className="gf-side-label">WORKSPACE</div>
        {account.role !== "member" && account.hasMemberProfile && (
          <a className="gx-btn gx-btn-light" href="/#/home">
            My member dashboard
          </a>
        )}
        <nav className="gf-nav" aria-label="Main navigation">
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              aria-label={label}
              title={sidebarCollapsed ? label : undefined}
              aria-current={activeNav === label ? "page" : undefined}
              onClick={() => navigate(label)}
              className={activeNav === label ? "is-active" : ""}
            >
              <Icon size={18} strokeWidth={activeNav === label ? 2.1 : 1.7} />
              <span>{label}</span>
              {label === "Attendance" &&
                inside > 0 &&
                account.role === "admin" && (
                  <i className="gf-nav-count">{inside}</i>
                )}
            </button>
          ))}
        </nav>
        <div className="gf-sidebar-bottom">
          <button
            className="gf-sidebar-profile"
            onClick={logout}
            aria-label="Sign out"
          >
            <span className="gf-owner-avatar">{initials(account.name)}</span>
            <span>
              <b>{account.name}</b>
              <small>{roleLabel[account.role]} · Sign out</small>
            </span>
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <main className="gf-main" inert={isPhone && mobileMenu}>
        <header className="gf-topbar">
          <button
            className="gf-mobile-menu-button"
            ref={menuButton}
            aria-label="Open menu"
            aria-expanded={mobileMenu}
            aria-controls="gym-navigation"
            onClick={() => setMobileMenu(true)}
          >
            <Menu size={21} />
          </button>
          <div className="gf-breadcrumb">
            <strong className="gf-app-name">Evolix GymFlow</strong>{" "}
            <span className="gf-header-divider">/</span>{" "}
            <span className="gf-header-gym">{gymName}</span>{" "}
            <span className="gf-header-divider">/</span>{" "}
            <b className="gf-header-view">{activeNav}</b>
          </div>
          <div className="gf-topbar-right">
            <span className="gx-account-role">{roleLabel[account.role]}</span>
            <button
              className="gx-icon-btn"
              aria-label="Sign out"
              title="Sign out"
              onClick={logout}
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <div className="gf-content">
          <GymWorkspace activeNav={activeNav} navigate={navigate} />
          <footer className="gf-footer">
            <EvolixCredit />
            <span>Private club records · IST</span>
          </footer>
        </div>
      </main>
      <nav
        className="gf-mobile-nav"
        aria-label="Mobile navigation"
        inert={isPhone && mobileMenu}
      >
        {navigation.slice(0, 4).map(({ label, icon: Icon }) => (
          <button
            key={label}
            aria-label={label}
            aria-current={activeNav === label ? "page" : undefined}
            className={activeNav === label ? "is-active" : ""}
            onClick={() => navigate(label)}
          >
            <Icon size={19} />
            <small>{label.replace("My ", "")}</small>
          </button>
        ))}
        {navigation.length > 4 && (
          <button
            aria-label="More screens"
            aria-expanded={mobileMenu}
            aria-controls="gym-navigation"
            className={
              navigation.slice(4).some(item => item.label === activeNav)
                ? "is-active"
                : ""
            }
            onClick={() => setMobileMenu(true)}
          >
            <Menu size={19} />
            <small>More</small>
          </button>
        )}
      </nav>
    </div>
  );
}
import { EvolixCredit } from "@shared/EvolixCredit";
