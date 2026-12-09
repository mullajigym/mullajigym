import { beforeEach, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => {
  vi.stubEnv("VITE_API_ORIGIN", "https://mullajigym.pages.dev");
  return {
    native: true,
    api: vi.fn(),
    setCsrf: vi.fn(),
    getSecureCredentials: vi.fn(),
    setCredentials: vi.fn(),
    isCredentialsSaved: vi.fn(),
    getSecureData: vi.fn(),
    setData: vi.fn(),
    isDataSaved: vi.fn(),
    deleteData: vi.fn(),
    isAvailable: vi.fn(),
    verifyIdentity: vi.fn(),
    deleteCredentials: vi.fn(),
    unlockSavedAttendance: vi.fn(),
  };
});
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => bridge.native },
}));
vi.mock("../member-client/src/api", () => ({
  api: bridge.api,
  setCsrf: bridge.setCsrf,
}));
vi.mock("../member-client/src/attendanceOffline", () => ({
  unlockSavedAttendance: bridge.unlockSavedAttendance,
  denyOfflineAttendance: vi.fn(),
}));
vi.mock("@capgo/capacitor-native-biometric", () => ({
  NativeBiometric: bridge,
  AccessControl: { BIOMETRY_CURRENT_SET: 1 },
}));
import {
  quickSignIn,
  enableQuickSignIn,
  restoreSignIn,
  passwordSignIn,
  markSignedOut,
  localQuickSignInAvailable,
} from "../member-client/src/quickAuth";
const user = { id: "42", role: "member" };
const session = { user, csrf: "fictional-csrf" };
beforeEach(() => {
  for (const value of Object.values(bridge))
    if (typeof value === "function") value.mockReset();
  bridge.native = true;
  vi.stubGlobal("navigator", { onLine: true });
  bridge.unlockSavedAttendance.mockResolvedValue(null);
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  });
  bridge.isDataSaved.mockResolvedValue({ isSaved: false });
  bridge.isCredentialsSaved.mockResolvedValue({ isSaved: false });
  bridge.isAvailable.mockResolvedValue({
    isAvailable: true,
    strongBiometryIsAvailable: true,
  });
  bridge.deleteCredentials.mockResolvedValue(undefined);
  bridge.deleteData.mockResolvedValue(undefined);
});
async function enroll() {
  bridge.api.mockResolvedValue({ token: "fictional-issued", accountId: "42" });
  await enableQuickSignIn();
  bridge.isDataSaved.mockResolvedValue({ isSaved: true });
}
it("enrollment verifies the device and protects a token with per-use Keystore access", async () => {
  await enroll();
  expect(bridge.verifyIdentity).toHaveBeenCalledOnce();
  expect(bridge.setData).toHaveBeenCalledWith(
    expect.objectContaining({
      accessControl: 1,
      authValidityDuration: 0,
    })
  );
  expect(bridge.setCredentials).not.toHaveBeenCalled();
  expect(JSON.parse(bridge.setData.mock.calls[0][0].value)).toMatchObject({
    accountId: "42",
    token: "fictional-issued",
  });
  expect(
    JSON.parse(bridge.setData.mock.calls[0][0].value).expiresAt
  ).toBeGreaterThan(Date.now() + 29 * 86400000);
  expect(await localQuickSignInAvailable()).toBe(true);
});
it("cancelling enrollment issues no server credential", async () => {
  bridge.verifyIdentity.mockRejectedValue(new Error("Cancelled"));
  await expect(enableQuickSignIn()).rejects.toThrow("Cancelled");
  expect(bridge.api).not.toHaveBeenCalled();
});
it("offline fingerprint opens only matching saved attendance without a server session or token rotation", async () => {
  await enroll();
  const expiresAt = Date.now() + 86400000,
    cache = { user, verifiedAt: Date.now(), queue: [] };
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({
      accountId: "42",
      token: "fictional-issued",
      expiresAt,
    }),
  });
  bridge.unlockSavedAttendance.mockResolvedValue(cache);
  bridge.api.mockReset();
  bridge.setData.mockClear();
  bridge.setCsrf.mockClear();
  vi.stubGlobal("navigator", { onLine: false });
  expect(await quickSignIn()).toEqual({ offlineAttendance: cache });
  expect(bridge.unlockSavedAttendance).toHaveBeenCalledWith("42", expiresAt);
  expect(bridge.api).not.toHaveBeenCalled();
  expect(bridge.setData).not.toHaveBeenCalled();
  expect(bridge.setCsrf).not.toHaveBeenCalled();
});
it("a known revoked device cannot regain offline access and password checks never run offline", async () => {
  await enroll();
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({
      accountId: "42",
      token: "fictional-issued",
      expiresAt: Date.now() + 86400000,
    }),
  });
  bridge.api.mockRejectedValue(
    Object.assign(new Error("Revoked"), { status: 401 })
  );
  await expect(quickSignIn()).rejects.toThrow("Revoked");
  vi.stubGlobal("navigator", { onLine: false });
  bridge.api.mockClear();
  await expect(quickSignIn()).rejects.toThrow(/connect.*once/i);
  expect(bridge.unlockSavedAttendance).not.toHaveBeenCalled();
  await expect(passwordSignIn("member", "fictional")).rejects.toThrow(
    /connect.*password/i
  );
  expect(bridge.api).not.toHaveBeenCalled();
});
it("a failed enrollment save revokes the newly issued token", async () => {
  bridge.api.mockResolvedValue({ token: "fictional-issued", accountId: "42" });
  bridge.setData.mockRejectedValue(new Error("Storage failed"));
  await expect(enableQuickSignIn()).rejects.toThrow("Storage failed");
  expect(bridge.api).toHaveBeenLastCalledWith(
    "/security/device/revoke",
    "POST",
    { token: "fictional-issued" }
  );
});
it("cancelled biometric unlock cannot call the login endpoint", async () => {
  bridge.isDataSaved.mockResolvedValue({ isSaved: true });
  bridge.getSecureData.mockRejectedValue(new Error("Cancelled"));
  await expect(quickSignIn()).rejects.toThrow("Cancelled");
  expect(bridge.api).not.toHaveBeenCalled();
});
it("rotation saves without a second prompt and acknowledges only after persistence", async () => {
  bridge.isDataSaved.mockResolvedValue({ isSaved: true });
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-old" }),
  });
  bridge.api.mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  expect(await quickSignIn()).toEqual(session);
  expect(bridge.api).toHaveBeenNthCalledWith(1, "/auth/device", "POST", {
    token: "fictional-old",
    stagedRotation: true,
  });
  expect(bridge.setData).toHaveBeenCalledWith(
    expect.objectContaining({
      accessControl: 1,
      authValidityDuration: 0,
    })
  );
  expect(bridge.api).toHaveBeenLastCalledWith(
    "/security/device/revoke",
    "POST",
    { token: "fictional-old" }
  );
  expect(bridge.setCredentials).not.toHaveBeenCalled();
});
it("a failed rotation save does not turn successful login back into a password request", async () => {
  bridge.isDataSaved.mockResolvedValue({ isSaved: true });
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-old" }),
  });
  bridge.api.mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  bridge.setData.mockRejectedValue(new Error("Storage failed"));
  const result = await quickSignIn();
  expect(result.user).toEqual(user);
  expect(result.quickSignInWarning).toMatch(/remember|save/i);
  expect(bridge.api).toHaveBeenLastCalledWith(
    "/security/device/revoke",
    "POST",
    { token: "fictional-new" }
  );
});
it("existing protected credentials migrate after a successful legacy unlock", async () => {
  bridge.isCredentialsSaved.mockResolvedValue({ isSaved: true });
  bridge.getSecureCredentials.mockResolvedValue({
    password: "fictional-legacy",
    username: "member-device",
  });
  bridge.api.mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  await quickSignIn();
  expect(bridge.getSecureCredentials).toHaveBeenCalledOnce();
  expect(bridge.setData).toHaveBeenCalledOnce();
  expect(bridge.deleteCredentials).toHaveBeenCalledOnce();
});
it("missing enrollment explains how to enable fingerprint after first login", async () => {
  await expect(quickSignIn()).rejects.toThrow(/sign in.*enable fingerprint/i);
  expect(bridge.api).not.toHaveBeenCalled();
});
it("a valid remembered session opens without another password or biometric prompt", async () => {
  bridge.api.mockResolvedValue(session);
  expect(await restoreSignIn()).toEqual(session);
  expect(bridge.getSecureData).not.toHaveBeenCalled();
});
it("an expired session restores the same opted-in account through biometric unlock", async () => {
  await enroll();
  bridge.api
    .mockReset()
    .mockRejectedValueOnce(Object.assign(new Error("Expired"), { status: 401 }))
    .mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-issued" }),
  });
  expect((await restoreSignIn()).user.id).toBe("42");
  expect(bridge.getSecureData).toHaveBeenCalledOnce();
});
it("explicit sign-out prevents automatic biometric re-login", async () => {
  await enroll();
  markSignedOut();
  bridge.api
    .mockReset()
    .mockRejectedValue(Object.assign(new Error("Expired"), { status: 401 }));
  await expect(restoreSignIn()).rejects.toThrow("Expired");
  expect(bridge.getSecureData).not.toHaveBeenCalled();
});
it("another account cannot silently auto-restore the old device owner", async () => {
  await enroll();
  bridge.api.mockResolvedValue({
    user: { id: "99", role: "member" },
    csrf: "other",
  });
  await passwordSignIn("another-member", "fictional-only", true);
  expect(await localQuickSignInAvailable()).toBe(false);
  bridge.api.mockRejectedValue(
    Object.assign(new Error("Expired"), { status: 401 })
  );
  await expect(restoreSignIn()).rejects.toThrow("Expired");
  expect(bridge.getSecureData).not.toHaveBeenCalled();
});
it("native login sends the remember choice while browser login keeps its contract", async () => {
  bridge.api.mockResolvedValue(session);
  await passwordSignIn("member", "fictional", true);
  expect(bridge.api).toHaveBeenLastCalledWith("/auth/login", "POST", {
    username: "member",
    password: "fictional",
    rememberDevice: true,
  });
  bridge.native = false;
  await passwordSignIn("member", "fictional", true);
  expect(bridge.api).toHaveBeenLastCalledWith("/auth/login", "POST", {
    username: "member",
    password: "fictional",
  });
});
it("concurrent restore requests share one biometric unlock and token rotation", async () => {
  bridge.isDataSaved.mockResolvedValue({ isSaved: true });
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-old" }),
  });
  bridge.api.mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  await Promise.all([quickSignIn(), quickSignIn()]);
  expect(bridge.getSecureData).toHaveBeenCalledOnce();
  expect(
    bridge.api.mock.calls.filter(call => call[0] === "/auth/device")
  ).toHaveLength(1);
});
it("a revoked token disables automatic restore without erasing any member records", async () => {
  await enroll();
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-issued" }),
  });
  bridge.api.mockRejectedValue(
    Object.assign(new Error("Revoked"), { status: 401 })
  );
  await expect(quickSignIn()).rejects.toThrow("Revoked");
  expect(await localQuickSignInAvailable()).toBe(false);
  expect(bridge.deleteData).not.toHaveBeenCalled();
});
it("temporary network failure preserves the opted-in device and its retry", async () => {
  await enroll();
  bridge.getSecureData.mockResolvedValue({
    value: JSON.stringify({ accountId: "42", token: "fictional-issued" }),
  });
  bridge.api.mockRejectedValueOnce(new Error("Offline"));
  await expect(quickSignIn()).rejects.toThrow("Offline");
  expect(await localQuickSignInAvailable()).toBe(true);
  bridge.api.mockResolvedValue({ ...session, deviceToken: "fictional-new" });
  expect((await quickSignIn()).user).toEqual(user);
});
