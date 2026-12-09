import type { Data } from "../shared/domain.ts";
import type { AttendanceEvent } from "../../server/member-app/attendance";
import {
  automaticCheckoutAt,
  dueAutomaticCheckout,
  attendedOnDay,
} from "../../shared/automatic-checkout";

export type Visit = {
  id: number;
  checkIn: string;
  checkOut: string | null;
  source?: string;
  autoCheckoutAt?: string;
  automaticCheckout?: boolean;
};
export type QueuedAttendance = { event: AttendanceEvent; error?: string };
export type AttendanceCache = {
  user: Data;
  visits: Visit[];
  active: boolean;
  verifiedAt: number;
  queue: QueuedAttendance[];
  reviewArchive?: QueuedAttendance[];
  offlineUntil?: number;
};
type Stored = {
  owner: string;
  key: CryptoKey;
  iv: Uint8Array;
  encrypted: ArrayBuffer;
};
const pointer = "mullaji-attendance-active-v1";
const lastOwner = "mullaji-attendance-last-owner-v1";
const deniedAccess = (account: string) =>
  "mullaji-attendance-denied-" + account;
const recentAccess = 12 * 3600000;
const rememberedAccess = 30 * 86400000;
export const attendanceAccessUntil = (value: AttendanceCache) =>
  Math.max(
    value.verifiedAt + recentAccess,
    Math.min(value.offlineUntil || 0, value.verifiedAt + rememberedAccess)
  );
let database: Promise<IDBDatabase> | undefined;
let tail: Promise<unknown> = Promise.resolve();
const changed = () => dispatchEvent(new Event("mullaji-attendance-changed"));
// Fitness storage keeps its original owner even when that person uses a staff login.
export const attendanceAccountId = (user: Data) =>
  String(user.fitnessAccountId || user.id || "");
export function mergeAttendanceQueues(
  existing: QueuedAttendance[],
  incoming: QueuedAttendance[]
) {
  const result = existing.map(q => ({ ...q }));
  for (const entry of incoming) {
    const previous = result.find(q => q.event.id === entry.event.id);
    if (!previous) result.push(entry);
    else if (JSON.stringify(previous.event) !== JSON.stringify(entry.event))
      result.push({
        ...entry,
        error:
          "Saved entries share an ID with different details. Review them with the front desk.",
      });
    else if (entry.error) previous.error ||= entry.error;
  }
  return result;
}

function db() {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("mullaji-attendance-v1", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("accounts", { keyPath: "owner" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(
        new Error(
          "Phone storage is unavailable. Connect before recording attendance."
        )
      );
    };
  }));
}
async function read(owner: string): Promise<Stored | undefined> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction("accounts")
      .objectStore("accounts")
      .get(owner);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function decrypt(stored: Stored): Promise<AttendanceCache> {
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: stored.iv as Uint8Array<ArrayBuffer>,
      additionalData: new TextEncoder().encode(stored.owner),
    },
    stored.key,
    stored.encrypted
  );
  const value = JSON.parse(new TextDecoder().decode(plain));
  if (
    attendanceAccountId(value.user) !== stored.owner &&
    String(value.user.id) !== stored.owner
  )
    throw new Error("Saved attendance belongs to a different account.");
  return value;
}
async function write(owner: string, key: CryptoKey, value: AttendanceCache) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(owner) },
    key,
    new TextEncoder().encode(JSON.stringify(value))
  );
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction("accounts", "readwrite");
    transaction.objectStore("accounts").put({ owner, key, iv, encrypted });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(
        transaction.error ||
          new Error(
            "Attendance was not saved. Free some storage and try again."
          )
      );
  });
  changed();
}
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const locked = async (): Promise<T> =>
    typeof navigator !== "undefined" && navigator.locks
      ? await navigator.locks.request("mullaji-attendance-v1", run)
      : await run();
  const next = tail.then(locked, locked);
  tail = next.catch(() => {});
  return next;
}
export function lockOfflineAttendance() {
  try {
    localStorage.removeItem(pointer);
  } catch {
    /* Online sign-in does not depend on local storage. */
  }
  changed();
}
export function denyOfflineAttendance(accountId: string) {
  try {
    localStorage.setItem(deniedAccess(accountId), "true");
  } catch {
    /* No offline grant is created. */
  }
  lockOfflineAttendance();
}
export async function loadAttendance(): Promise<AttendanceCache | null> {
  return exclusive(async () => {
    const owner = localStorage.getItem(pointer);
    if (!owner) return null;
    const stored = await read(owner);
    if (!stored) return null;
    const value = await decrypt(stored);
    if (appendAutomaticCheckout(value)) await write(owner, stored.key, value);
    return value;
  });
}
export async function resumeAttendance() {
  const value = await loadAttendance();
  // Offline access only resumes a recently verified, still signed-in device session.
  return value && attendanceAccessUntil(value) > Date.now() ? value : null;
}
export async function unlockSavedAttendance(
  accountId: string,
  protectedExpiry?: number
): Promise<AttendanceCache | null> {
  return exclusive(async () => {
    if (localStorage.getItem(deniedAccess(accountId)) === "true") return null;
    const owner =
      localStorage.getItem(lastOwner) || localStorage.getItem(pointer);
    const stored = owner ? await read(owner) : undefined;
    if (!owner || !stored) return null;
    const value = await decrypt(stored);
    if (String(value.user.id) !== accountId) return null;
    const until = Number.isFinite(protectedExpiry)
      ? Math.min(protectedExpiry!, value.verifiedAt + rememberedAccess)
      : value.verifiedAt + recentAccess;
    if (until <= Date.now()) return null;
    value.offlineUntil = until;
    appendAutomaticCheckout(value);
    await write(owner, stored.key, value);
    localStorage.setItem(pointer, owner);
    changed();
    return value;
  });
}
export function rememberAttendance(
  user: Data,
  visits: Visit[],
  active: boolean
) {
  if (!user.id || (user.role !== "member" && !user.hasMemberProfile))
    return Promise.resolve();
  return exclusive(async () => {
    const owner = attendanceAccountId(user),
      stored = await read(owner);
    const old = stored ? await decrypt(stored) : null;
    const former =
      owner !== String(user.id) ? await read(String(user.id)) : undefined;
    const migrated = former ? await decrypt(former) : null;
    const key =
      stored?.key ||
      (await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      ));
    await write(owner, key, {
      user,
      visits,
      active,
      verifiedAt: Date.now(),
      queue: mergeAttendanceQueues(old?.queue || [], migrated?.queue || []),
      reviewArchive: [
        ...new Map(
          [
            ...(old?.reviewArchive || []),
            ...(migrated?.reviewArchive || []),
          ].map(q => [JSON.stringify(q), q])
        ).values(),
      ],
    });
    if (
      former &&
      migrated &&
      (migrated.queue.length || migrated.reviewArchive?.length)
    )
      await write(String(user.id), former.key, {
        ...migrated,
        queue: [],
        reviewArchive: [],
      });
    localStorage.setItem(pointer, owner);
    localStorage.setItem(lastOwner, owner);
    localStorage.removeItem(deniedAccess(String(user.id)));
    changed();
  });
}
export function attendanceView(cache: AttendanceCache) {
  const visits = cache.visits.map(v => ({ ...v }));
  for (const { event, error } of cache.queue) {
    if (error) break;
    if (event.action === "check-in")
      visits.unshift({
        id: -1,
        checkIn: event.recordedAt,
        checkOut: null,
        source: "PENDING",
        ...(event.autoCheckoutMinutes === 90
          ? { autoCheckoutAt: automaticCheckoutAt(event.recordedAt) }
          : {}),
      });
    else {
      const open = visits.find(v => !v.checkOut);
      if (open) {
        open.checkOut = event.recordedAt;
        open.automaticCheckout = event.source === "AUTO";
      }
    }
  }
  return visits;
}
function appendAutomaticCheckout(value: AttendanceCache) {
  if (value.queue.some(q => q.error)) return false;
  const due = dueAutomaticCheckout(attendanceView(value), Date.now());
  if (!due) return false;
  const last = value.queue.at(-1)?.event;
  value.queue.push({
    event: {
      id: crypto.randomUUID(),
      source: "AUTO",
      action: "check-out",
      recordedAt: due.autoCheckoutAt!,
      expectedLatestId: value.visits.length
        ? Math.max(...value.visits.map(v => v.id))
        : null,
      expectedOpenId: value.visits.find(v => !v.checkOut)?.id ?? null,
      ...(last ? { parentId: last.id } : {}),
    },
  });
  return true;
}
export function recordAttendance(
  source: "MANUAL" | "NFC",
  tagKey?: string,
  intendedAction?: "check-in" | "check-out"
) {
  return exclusive(async () => {
    const owner = localStorage.getItem(pointer),
      stored = owner ? await read(owner) : undefined;
    if (!owner || !stored)
      throw new Error(
        "Sign in online once to prepare offline attendance on this phone."
      );
    const value = await decrypt(stored);
    if (appendAutomaticCheckout(value)) await write(owner, stored.key, value);
    if (!value.active)
      throw new Error(
        "Your membership is inactive. Ask the front desk for help."
      );
    if (attendanceAccessUntil(value) <= Date.now())
      throw new Error(
        "Sign in online again before recording attendance. Previously saved entries are safe."
      );
    if (value.queue.some(q => q.error))
      throw new Error(
        "An earlier attendance entry needs review. Connect and resolve it before recording another."
      );
    if (value.queue.length >= 200)
      throw new Error(
        "Connect to upload your saved attendance before adding more."
      );
    const visible = attendanceView(value),
      open = visible.find(v => !v.checkOut);
    if (!open && attendedOnDay(visible))
      throw new Error(
        "Your attendance is completed today. You can check in again tomorrow (India time)."
      );
    const last = value.queue.at(-1)?.event;
    if (intendedAction && intendedAction !== (open ? "check-out" : "check-in"))
      throw new Error(
        "Your attendance changed. Review the current visit before confirming again."
      );
    const event: AttendanceEvent = {
      id: crypto.randomUUID(),
      source,
      action: open ? "check-out" : "check-in",
      recordedAt: new Date().toISOString(),
      expectedLatestId: value.visits.length
        ? Math.max(...value.visits.map(v => v.id))
        : null,
      expectedOpenId: value.visits.find(v => !v.checkOut)?.id ?? null,
      ...(last ? { parentId: last.id } : {}),
      ...(!open ? { autoCheckoutMinutes: 90 as const } : {}),
      ...(tagKey ? { tagKey } : {}),
    };
    value.queue.push({ event });
    await write(owner, stored.key, value);
    return event;
  });
}
type Transport = (
  path: string,
  method?: string,
  body?: unknown
) => Promise<any>;
export async function retainAttendanceForReview(send: Transport) {
  const owner = localStorage.getItem(pointer),
    auth = await send("/auth/me");
  if (!owner || attendanceAccountId(auth.user) !== owner)
    throw new Error("Sign in with the account that recorded these entries.");
  const state = await send("/state");
  await exclusive(async () => {
    if (localStorage.getItem(pointer) !== owner)
      throw new Error("Your account changed. Sign in again.");
    const stored = await read(owner);
    if (!stored) return;
    const value = await decrypt(stored);
    if (!value.queue.some(q => q.error))
      throw new Error("There are no conflicting entries to review.");
    value.reviewArchive = [
      ...(value.reviewArchive || []),
      ...value.queue.map(q => ({
        ...q,
        error:
          q.error ||
          "Dependent entry retained for front-desk review; not uploaded.",
      })),
    ];
    value.queue = [];
    value.visits = state.club.visits;
    value.active = !!state.club.membership.active;
    await write(owner, stored.key, value);
  });
}
let syncing: Promise<void> | null = null;
export function syncAttendance(
  send: Transport,
  setCsrf: (value: string) => void
): Promise<void> {
  if (syncing) return syncing;
  syncing = exclusive(async () => {
    const owner = localStorage.getItem(pointer);
    if (!owner) return;
    const stored = await read(owner);
    if (!stored) return;
    const value = await decrypt(stored);
    if (appendAutomaticCheckout(value)) await write(owner, stored.key, value);
    if (!value.queue.length) return;
    const auth = await send("/auth/me");
    if (attendanceAccountId(auth.user) !== owner)
      throw new Error(
        "Sign in with the account that recorded this attendance before uploading."
      );
    setCsrf(auth.csrf);
    value.verifiedAt = Date.now();
    while (value.queue.length) {
      // A sign-out/account change never sends another queued event for the previous owner.
      if (localStorage.getItem(pointer) !== owner) return;
      const pending = value.queue[0];
      if (pending.error) break;
      try {
        // The local deadline marker is not needed on the wire; older servers accept the original payload.
        const sent = { ...pending.event };
        delete sent.autoCheckoutMinutes;
        const result = await send(
          "/club/attendance/events",
          "POST",
          sent
        );
        value.visits = [
          result.visit,
          ...value.visits.filter(v => v.id !== result.visit.id),
        ];
        value.queue.shift();
        await write(owner, stored.key, value);
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status && ![401, 408, 429].includes(status) && status < 500) {
          pending.error = (error as Error).message;
          await write(owner, stored.key, value);
        }
        throw error;
      }
    }
  }).finally(() => {
    syncing = null;
  });
  return syncing;
}
