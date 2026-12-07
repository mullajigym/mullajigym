import { beforeEach, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => {
  vi.stubEnv("VITE_API_ORIGIN", "https://mullajigym.pages.dev");
  return {
    api: vi.fn(),
    getSecureCredentials: vi.fn(),
    setCredentials: vi.fn(),
    isAvailable: vi.fn(),
    deleteCredentials: vi.fn(),
  };
});
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock("../member-client/src/api", () => ({ api: bridge.api }));
vi.mock("@capgo/capacitor-native-biometric", () => ({
  NativeBiometric: bridge,
  AccessControl: { BIOMETRY_CURRENT_SET: 2 },
}));
import { quickSignIn, enableQuickSignIn } from "../member-client/src/quickAuth";
beforeEach(() => {
  for (const mock of Object.values(bridge)) mock.mockReset();
});
it("cancelled biometric decryption cannot call the live login endpoint", async () => {
  bridge.getSecureCredentials.mockRejectedValue(new Error("Cancelled"));
  await expect(quickSignIn()).rejects.toThrow("Cancelled");
  expect(bridge.api).not.toHaveBeenCalled();
});
it("successful biometric unlock rotates the opaque device token without a stored account password", async () => {
  bridge.getSecureCredentials.mockResolvedValue({
    username: "member-device",
    password: "fictional-opaque-old",
  });
  bridge.api.mockResolvedValue({ deviceToken: "fictional-opaque-new" });
  await quickSignIn();
  expect(bridge.api).toHaveBeenCalledWith("/auth/device", "POST", {
    token: "fictional-opaque-old",
  });
  expect(bridge.setCredentials).toHaveBeenCalledWith(
    expect.objectContaining({
      password: "fictional-opaque-new",
      accessControl: 2,
      authValidityDuration: 0,
    })
  );
});
it("failed secure enrollment revokes the newly issued device token", async () => {
  bridge.isAvailable.mockResolvedValue({ isAvailable: true });
  bridge.api.mockResolvedValue({ token: "fictional-issued" });
  bridge.setCredentials.mockRejectedValue(new Error("Cancelled"));
  await expect(enableQuickSignIn()).rejects.toThrow("Cancelled");
  expect(bridge.api).toHaveBeenLastCalledWith(
    "/security/device/revoke",
    "POST",
    { token: "fictional-issued" }
  );
});
