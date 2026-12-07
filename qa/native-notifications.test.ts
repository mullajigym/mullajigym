import { beforeEach, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  getPending: vi.fn(),
  cancel: vi.fn(),
  listChannels: vi.fn(),
  createChannel: vi.fn(),
  schedule: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" },
}));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: bridge,
}));
vi.mock("react", () => ({
  useRef: (value: unknown) => ({ current: value }),
  useEffect: (effect: () => void) => effect(),
}));
import {
  syncMemberNotifications,
  testMemberPhoneAlerts,
  useMemberReminders,
} from "../member-client/src/memberReminders";
import { memberAlertSound } from "../member-client/shared/notification-sound";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-01-07T03:00:00Z"));
  for (const mock of Object.values(bridge)) mock.mockReset();
  bridge.checkPermissions.mockResolvedValue({ display: "granted" });
  bridge.requestPermissions.mockResolvedValue({ display: "granted" });
  bridge.getPending.mockResolvedValue({ notifications: [] });
  bridge.listChannels.mockResolvedValue({ channels: [] });
  bridge.schedule.mockResolvedValue({ notifications: [] });
});
it("loading or offline attendance does not cancel alerts already scheduled on the phone", async () => {
  useMemberReminders(null);
  await Promise.resolve();
  expect(bridge.cancel).not.toHaveBeenCalled();
  expect(bridge.getPending).not.toHaveBeenCalled();
});
it("schedules both water and protein with the provided tone without exact-alarm permission", async () => {
  await syncMemberNotifications({
    profile: {
      timezone: "Asia/Kolkata",
      intensity: "NORMAL",
      quietStart: "22:00",
      quietEnd: "07:00",
    },
    member: {
      initialKg: 68,
      initialCm: 175,
      age: 25,
      sex: "MALE",
      goal: "FIT",
      activity: "MODERATE",
      trainingPlan: "FULL1",
      days: [1],
      reminders: true,
      reminderStart: "09:00",
      reminderEnd: "20:00",
      waterEveryMinutes: 120,
      trainingTime: "18:00",
      startedOn: "2030-01-07",
    },
    club: {},
    items: [],
    events: [],
  });
  const notifications = bridge.schedule.mock.calls[0][0].notifications;
  expect(notifications.some((n: any) => n.extra.kind === "WATER")).toBe(true);
  expect(notifications.some((n: any) => n.extra.kind === "PROTEIN")).toBe(true);
  expect(
    notifications.every(
      (n: any) =>
        n.sound === memberAlertSound.file &&
        n.isExactNotification === false &&
        n.schedule.allowWhileIdle
    )
  ).toBe(true);
  expect(new Set(notifications.map((n: any) => n.id)).size).toBe(
    notifications.length
  );
});
it("logout cancels owned scheduled and test reminders while preserving unrelated IDs", async () => {
  bridge.checkPermissions.mockResolvedValue({ display: "denied" });
  bridge.getPending.mockResolvedValue({
    notifications: [
      { id: 410001 },
      { id: 411000 },
      { id: 411001 },
      { id: 999 },
    ],
  });
  await syncMemberNotifications(null);
  expect(bridge.cancel).toHaveBeenCalledWith({
    notifications: [{ id: 410001 }, { id: 411000 }, { id: 411001 }],
  });
  expect(bridge.schedule).not.toHaveBeenCalled();
});
it("phone test alerts have two distinct IDs and change no saved fitness record", async () => {
  await testMemberPhoneAlerts();
  const n = bridge.schedule.mock.calls[0][0].notifications;
  expect(n.map((v: any) => v.id)).toEqual([411000, 411001]);
  expect(n.map((v: any) => v.extra.kind)).toEqual(["WATER", "PROTEIN"]);
  expect(n[0].schedule.at.getTime()).toBe(Date.now() + 60000);
  expect(n[1].schedule.at.getTime()).toBe(Date.now() + 120000);
  expect(
    n.every((v: any) => v.extra.test && v.isExactNotification === false)
  ).toBe(true);
});
it("denied notification permission schedules nothing", async () => {
  bridge.requestPermissions.mockResolvedValue({ display: "denied" });
  await expect(testMemberPhoneAlerts()).rejects.toThrow("Allow Mullaji Gym");
  expect(bridge.schedule).not.toHaveBeenCalled();
});
