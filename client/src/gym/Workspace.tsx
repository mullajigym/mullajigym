import { useState } from "react";
import { istDay } from "@shared/gym";
import { useGymAccount } from "./Auth";
import { Dashboard } from "./Dashboard";
import { Members } from "./Members";
import { Fees } from "./Fees";
import { Attendance } from "./Attendance";
import { Leaderboard } from "./Leaderboard";
import { MemberPortal, MemberSelector } from "./Profile";
import { Settings } from "./Settings";
import { IncomeExpenses } from "./IncomeExpenses";

export function GymWorkspace({
  activeNav,
  navigate,
}: {
  activeNav: string;
  navigate: (label: string) => void;
}) {
  const { account } = useGymAccount();
  const [month, setMonth] = useState(istDay().slice(0, 7));
  const common = { month, setMonth };
  if (activeNav === "Leaderboard")
    return (
      <div className="gx-workspace">
        <Leaderboard {...common} />
      </div>
    );
  if (account.role === "member") {
    const view =
      {
        "My dashboard": "Overview",
        "My attendance": "Attendance",
        "My fees": "Fees",
        "My progress": "Progress",
        "My workouts": "Workouts",
        "Weekly reports": "Reports",
        "My profile": "Profile",
      }[activeNav] || "Overview";
    return (
      <div className="gx-workspace">
        <MemberPortal view={view} {...common} navigate={navigate} />
      </div>
    );
  }
  if (account.role === "frontdesk")
    return (
      <div className="gx-workspace">
        <Attendance {...common} searchOnly={activeNav === "Member search"} />
      </div>
    );
  return (
    <div className="gx-workspace">
      {activeNav === "Members" ? (
        <Members />
      ) : activeNav === "Fees & payments" ? (
        <Fees />
      ) : activeNav === "Attendance" ? (
        <Attendance {...common} />
      ) : activeNav === "Training & progress" ? (
        <MemberSelector view="Workouts" {...common} />
      ) : activeNav === "Reports" ? (
        <MemberSelector view="Reports" {...common} />
      ) : activeNav === "Settings" ? (
        <Settings />
      ) : activeNav === "Income & expenses" ? (
        <IncomeExpenses {...common} />
      ) : (
        <Dashboard {...common} navigate={navigate} />
      )}
    </div>
  );
}
