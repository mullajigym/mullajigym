import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import type { State } from "./api.ts";
import { memberReminderPlan } from "../shared/member-reminders.ts";
import { memberAlertSound } from "../shared/notification-sound.ts";
let alertAudio: HTMLAudioElement | undefined;
export function previewMemberAlert() {
  alertAudio ||= new Audio(memberAlertSound.webPath);
  alertAudio.currentTime = 0;
  return alertAudio.play();
}
async function ensureMemberChannel() {
  if (Capacitor.getPlatform() !== "android") return;
  try {
    const { channels } = await LocalNotifications.listChannels();
    if (channels.some(c => c.id === memberAlertSound.channelId)) return;
    const legacy = channels.find(c => c.id === "member-reminders");
    await LocalNotifications.createChannel({
      id: memberAlertSound.channelId,
      name: memberAlertSound.channelName,
      importance: legacy?.importance === 0 ? 0 : 3,
      sound: memberAlertSound.file,
      visibility: 0,
      vibration: true,
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "UNAVAILABLE") throw e;
  }
}
let queue = Promise.resolve();
let revision = 0;
export function syncMemberNotifications(state: State | null) {
  const current = ++revision;
  queue = queue
    .catch(() => {})
    .then(async () => {
      if (current !== revision || !Capacitor.isNativePlatform()) return;
      const permission = await LocalNotifications.checkPermissions();
      if (
        permission.display !== "granted" &&
        state?.member?.reminders &&
        state.profile.intensity !== "OFF"
      )
        return;
      const pending = await LocalNotifications.getPending();
      const ours = pending.notifications
        .filter(
          n =>
            (n.id >= 410000 && n.id < 411000) ||
            (!state && n.id >= 411000 && n.id < 411002)
        )
        .map(n => ({ id: n.id }));
      if (ours.length) await LocalNotifications.cancel({ notifications: ours });
      if (
        current !== revision ||
        !state?.member?.reminders ||
        state.profile.intensity === "OFF"
      )
        return;
      const plan = memberReminderPlan(state.member, state.profile, state.items);
      if (plan.length) {
        await ensureMemberChannel();
        await LocalNotifications.schedule({
          notifications: plan.map(n => ({
            id: n.id,
            title: n.title,
            body: n.body,
            schedule: { at: new Date(n.at), allowWhileIdle: true },
            isExactNotification: false,
            extra: { kind: n.kind },
            channelId: memberAlertSound.channelId,
            sound: memberAlertSound.file,
          })),
        });
      }
    });
  return queue;
}
export async function testMemberPhoneAlerts() {
  if (!Capacitor.isNativePlatform())
    throw new Error("Phone alert testing is available in the Android app.");
  const permission = await LocalNotifications.requestPermissions();
  if (permission.display !== "granted")
    throw new Error(
      "Allow Mullaji Gym notifications in your phone settings, then try again."
    );
  await ensureMemberChannel();
  await LocalNotifications.schedule({
    notifications: ["Water", "Protein"].map((kind, n) => ({
      id: 411000 + n,
      title: `Mullaji Gym · ${kind} test`,
      body: "This is a test alert. Your fitness records have not changed.",
      schedule: {
        at: new Date(Date.now() + (n + 1) * 60_000),
        allowWhileIdle: true,
      },
      isExactNotification: false,
      channelId: memberAlertSound.channelId,
      sound: memberAlertSound.file,
      extra: { kind: kind.toUpperCase(), test: true },
    })),
  });
  return "Water and protein test alerts are scheduled for about 1 and 2 minutes from now. Lock your screen to test background delivery. Android may delay them.";
}
export async function enableMemberReminders(state: State) {
  if (!state.member) throw new Error("Set up your member profile first.");
  if (Capacitor.isNativePlatform()) {
    const permission = await LocalNotifications.requestPermissions();
    if (permission.display !== "granted")
      throw new Error(
        "Notifications are not allowed. You can enable them in your phone settings."
      );
    await syncMemberNotifications({
      ...state,
      member: { ...state.member, reminders: true },
    });
    return "Scheduled on this device for up to seven days, renewed when you open the app. OS settings may delay delivery.";
  }
  if (!("Notification" in window) || !("serviceWorker" in navigator))
    throw new Error(
      "This browser does not support notifications. Your dashboard remains available."
    );
  const result = await Notification.requestPermission();
  if (result !== "granted")
    throw new Error(
      "Browser notifications are blocked. Enable them in site settings."
    );
  await navigator.serviceWorker.register("/sw.js");
  return "Enabled for this browser while the app is open. Closed-browser reminders need a separate push service.";
}
export function useMemberReminders(state: State | null) {
  const delivered = useRef(new Set<string>());
  useEffect(() => {
    if (!state) {
      delivered.current.clear();
      return;
    }
    // Loading or offline attendance mode must not cancel alerts already on the phone.
    // Sign-out/session revocation explicitly call syncMemberNotifications(null).
    void syncMemberNotifications(state).catch(() => {});
    if (
      Capacitor.isNativePlatform() ||
      !state.member?.reminders ||
      state.profile.intensity === "OFF"
    )
      return;
    const check = async () => {
      if (
        document.hidden ||
        !("Notification" in window) ||
        Notification.permission !== "granted"
      )
        return;
      const plan = memberReminderPlan(
        state.member!,
        state.profile,
        state.items,
        new Date(Date.now() - 90000)
      );
      for (const item of plan) {
        const key = item.kind + item.at;
        if (Date.parse(item.at) > Date.now() || delivered.current.has(key))
          continue;
        delivered.current.add(key);
        const worker = await navigator.serviceWorker.ready;
        const sounded = await previewMemberAlert()
          .then(() => true)
          .catch(() => false);
        await worker.showNotification(item.title, {
          body: item.body,
          tag: key,
          icon: "/assets/brand/mullaji-gym-mark.svg",
          data: { kind: item.kind },
          silent: sounded,
        });
      }
    };
    void check().catch(() => {});
    const timer = setInterval(() => void check().catch(() => {}), 30000);
    return () => clearInterval(timer);
  }, [state]);
}
