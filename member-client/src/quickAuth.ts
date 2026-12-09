import { Capacitor } from "@capacitor/core";
import {
  startAuthentication,
  startRegistration,
  browserSupportsWebAuthn,
} from "@simplewebauthn/browser";
import { api, setCsrf } from "./api.ts";
import {
  unlockSavedAttendance,
  denyOfflineAttendance,
} from "./attendanceOffline";
import { connectionUnavailable } from "../../shared/connectivity";

const server =
  "mullaji-gym-member:" +
  new URL(import.meta.env.VITE_API_ORIGIN || location.origin).host;
const key = server + ":remember";
const ownerKey = "mullaji-quick-account",
  accountKey = "mullaji-last-account",
  signedOutKey = "mullaji-explicit-signout";
function metadata(name: string, value?: string | null) {
  try {
    if (value === undefined) return localStorage.getItem(name);
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    /* These account identifiers are UI hints, never authentication credentials. */
  }
  return null;
}
function signedIn(value: any) {
  if (value.user.role !== "member" && !value.user.hasMemberProfile)
    denyOfflineAttendance(String(value.user.id));
  setCsrf(value.csrf);
  if (Capacitor.isNativePlatform()) {
    metadata(accountKey, String(value.user.id));
    metadata(signedOutKey, null);
  }
  return value;
}
export function markSignedOut() {
  metadata(signedOutKey, "true");
}
export async function passwordSignIn(
  username: string,
  password: string,
  rememberDevice = true
) {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new Error(
      "Connect to sign in with your password. A saved account can reopen offline attendance; enrolled Android fingerprint can unlock it."
    );
  return signedIn(
    await api("/auth/login", "POST", {
      username,
      password,
      ...(Capacitor.isNativePlatform() ? { rememberDevice } : {}),
    })
  );
}
export async function localQuickSignInAvailable() {
  if (!Capacitor.isNativePlatform()) return null;
  const { NativeBiometric } = await import("@capgo/capacitor-native-biometric");
  return (
    !!metadata(ownerKey) &&
    metadata(ownerKey) === metadata(accountKey) &&
    (await NativeBiometric.isDataSaved({ key })).isSaved
  );
}
export async function restoreSignIn() {
  try {
    return signedIn(await api("/auth/me"));
  } catch (error) {
    if (
      (error as any).status !== 401 ||
      !Capacitor.isNativePlatform() ||
      metadata(signedOutKey) === "true" ||
      !(await localQuickSignInAvailable())
    )
      throw error;
    return quickSignIn();
  }
}
let pendingSignIn: Promise<any> | undefined;
export function quickSignIn(): Promise<any> {
  if (!pendingSignIn)
    pendingSignIn = unlock().finally(() => {
      pendingSignIn = undefined;
    });
  return pendingSignIn;
}
async function unlock() {
  if (!Capacitor.isNativePlatform()) {
    if (!browserSupportsWebAuthn())
      throw new Error(
        "This browser does not support passkeys. Use your password."
      );
    const optionsJSON = await api("/auth/passkey/options", "POST", {});
    const response = await startAuthentication({ optionsJSON });
    return signedIn(await api("/auth/passkey/verify", "POST", response));
  }
  const { NativeBiometric, AccessControl } = await import(
    "@capgo/capacitor-native-biometric"
  );
  const stored = (await NativeBiometric.isDataSaved({ key })).isSaved;
  let token: string,
    expectedAccount: string | undefined,
    protectedExpiry: number | undefined;
  if (stored) {
    const data = JSON.parse(
      (
        await NativeBiometric.getSecureData({
          key,
          title: "Unlock Mullaji Gym",
          subtitle: "Use your fingerprint to sign in",
          maxAttempts: 3,
        })
      ).value
    );
    token = data.token;
    expectedAccount = data.accountId;
    protectedExpiry = data.expiresAt;
  } else {
    if (!(await NativeBiometric.isCredentialsSaved({ server })).isSaved)
      throw new Error(
        "Sign in once with your password, then enable fingerprint when asked."
      );
    token = (
      await NativeBiometric.getSecureCredentials({
        server,
        title: "Unlock Mullaji Gym",
        maxAttempts: 3,
      })
    ).password;
  }
  let response;
  const offline = async () =>
    expectedAccount && metadata(ownerKey) === expectedAccount
      ? await unlockSavedAttendance(expectedAccount, protectedExpiry).catch(
          () => null
        )
      : null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const saved = await offline();
    if (saved) {
      metadata(signedOutKey, null);
      return { offlineAttendance: saved };
    }
    throw new Error(
      "Connect and sign in once to prepare this account for offline attendance. Your saved entries are kept."
    );
  }
  try {
    response = await api("/auth/device", "POST", {
      token,
      stagedRotation: true,
    });
  } catch (error) {
    if ((error as any).status === 401) metadata(ownerKey, null);
    if (connectionUnavailable(error)) {
      const saved = await offline();
      if (saved) {
        metadata(signedOutKey, null);
        return { offlineAttendance: saved };
      }
    }
    throw error;
  }
  const { deviceToken, ...session } = response;
  if (expectedAccount && expectedAccount !== String(session.user.id))
    throw new Error(
      "This device credential belongs to another member. Use your password."
    );
  signedIn(session);
  try {
    // Per-use Android secure-data writes encrypt with the public key; only reads prompt.
    await NativeBiometric.setData({
      key,
      value: JSON.stringify({
        accountId: String(session.user.id),
        token: deviceToken,
        expiresAt: Date.now() + 30 * 86400000,
      }),
      accessControl: AccessControl.BIOMETRY_CURRENT_SET,
      authValidityDuration: 0,
    });
    metadata(ownerKey, String(session.user.id));
  } catch {
    metadata(ownerKey, null);
    await api("/security/device/revoke", "POST", { token: deviceToken }).catch(
      () => {}
    );
    return {
      ...session,
      quickSignInWarning:
        "Signed in, but this phone could not save fingerprint sign-in. Enable it again in Club.",
    };
  }
  await api("/security/device/revoke", "POST", { token }).catch(() => {});
  if (!stored)
    await NativeBiometric.deleteCredentials({ server }).catch(() => {});
  return session;
}
export async function enableQuickSignIn() {
  if (!Capacitor.isNativePlatform()) {
    const optionsJSON = await api("/security/passkey/options", "POST", {});
    const response = await startRegistration({ optionsJSON });
    await api("/security/passkey/verify", "POST", response);
    return;
  }
  const { NativeBiometric, AccessControl } = await import(
    "@capgo/capacitor-native-biometric"
  );
  const available = await NativeBiometric.isAvailable();
  if (!available.isAvailable || !available.strongBiometryIsAvailable)
    throw new Error(
      "Enroll a fingerprint in your phone settings first, then try again."
    );
  await NativeBiometric.verifyIdentity({
    title: "Enable Mullaji Gym fingerprint sign-in",
    subtitle: "Remember this member on this phone",
    maxAttempts: 3,
  });
  const { token, accountId } = await api("/security/device", "POST", {});
  try {
    await NativeBiometric.setData({
      key,
      value: JSON.stringify({
        accountId: String(accountId),
        token,
        expiresAt: Date.now() + 30 * 86400000,
      }),
      accessControl: AccessControl.BIOMETRY_CURRENT_SET,
      authValidityDuration: 0,
    });
    metadata(ownerKey, String(accountId));
    metadata(accountKey, String(accountId));
    metadata(signedOutKey, null);
  } catch (error) {
    await api("/security/device/revoke", "POST", { token }).catch(() => {});
    throw error;
  }
}
export async function forgetQuickSignIn() {
  await api("/security/quick-signin", "DELETE");
  if (Capacitor.isNativePlatform()) {
    const { NativeBiometric } = await import(
      "@capgo/capacitor-native-biometric"
    );
    await NativeBiometric.deleteData({ key });
    await NativeBiometric.deleteCredentials({ server }).catch(() => {});
    metadata(ownerKey, null);
  }
}
