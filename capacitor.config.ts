import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.mullajigym.member",
  appName: "Mullaji Gym",
  loggingBehavior: "none",
  webDir: "dist/native",
  server: { androidScheme: "https" },
  android: { allowMixedContent: false },
  plugins: {
    CapacitorCookies: { enabled: true },
    LocalNotifications: { smallIcon: "ic_stat_member", iconColor: "#719529" },
  },
};
export default config;
