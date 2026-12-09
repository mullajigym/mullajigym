if (location.hostname !== "localhost" || location.port !== "4120")
  throw Error(
    "This simulated native bridge is restricted to fictional local QA."
  );
const vault = "qa-simulated-native-vault",
  events = "qa-native-events";
const record = name =>
  localStorage.setItem(
    events,
    JSON.stringify([...JSON.parse(localStorage.getItem(events) || "[]"), name])
  );
export const Capacitor = {
  isNativePlatform: () => true,
  getPlatform: () => "android",
};
export const CapacitorHttp = {
  request: async options => {
    const source = new URL(options.url);
    if (
      ![location.origin, "https://mullajigym.pages.dev"].includes(source.origin)
    )
      throw Error("QA bridge refused a foreign API");
    const url = new URL(source.pathname + source.search, location.origin);
    const headers = { ...options.headers };
    delete headers.Origin;
    const response = await fetch(url, {
      method: options.method,
      headers,
      credentials: "include",
      body:
        options.data === undefined ? undefined : JSON.stringify(options.data),
    });
    return {
      status: response.status,
      data: await response.json(),
      headers: Object.fromEntries(response.headers),
    };
  },
};
export const App = {
  addListener: async () => ({ remove: async () => {} }),
  getLaunchUrl: async () => undefined,
};
export const AccessControl = { BIOMETRY_CURRENT_SET: 1 };
export const NativeBiometric = {
  isAvailable: async () => ({
    isAvailable: true,
    strongBiometryIsAvailable: true,
  }),
  verifyIdentity: async () => {
    record("enable-consent");
  },
  isDataSaved: async () => ({ isSaved: !!localStorage.getItem(vault) }),
  setData: async ({ key, value, accessControl, authValidityDuration }) => {
    if (accessControl !== 1 || authValidityDuration !== 0)
      throw Error("Unprotected vault write");
    record("save");
    localStorage.setItem(vault, JSON.stringify({ key, value }));
  },
  getSecureData: async () => {
    record("unlock");
    if (sessionStorage.getItem("qa-cancel-unlock")) {
      sessionStorage.removeItem("qa-cancel-unlock");
      throw Object.assign(Error("Cancelled"), { code: "16" });
    }
    return JSON.parse(localStorage.getItem(vault));
  },
  deleteData: async () => localStorage.removeItem(vault),
  isCredentialsSaved: async () => ({ isSaved: false }),
  deleteCredentials: async () => {},
};
export const LocalNotifications = {
  checkPermissions: async () => ({ display: "denied" }),
  getPending: async () => ({ notifications: [] }),
  cancel: async () => {},
  listChannels: async () => ({ channels: [] }),
  createChannel: async () => {},
  schedule: async () => {},
};
export function registerPlugin() {
  return {
    status: async () => ({ supported: false, enabled: false }),
    cancel: async () => {},
    openSettings: async () => {},
    scan: async () => {
      throw Error("No hardware in QA bridge");
    },
  };
}
document.addEventListener("DOMContentLoaded", () => {
  const label = document.createElement("p");
  label.textContent = "FICTIONAL QA · SIMULATED NATIVE SDK";
  label.style.cssText =
    "margin:0;padding:4px;text-align:center;background:#ffe5d2;color:#4a1f0b;font:11px sans-serif";
  document.body.prepend(label);
});
