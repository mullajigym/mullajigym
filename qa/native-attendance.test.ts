import { describe, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({
  native: true,
  scan: vi.fn(),
  cancel: vi.fn(),
  status: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => bridge.native },
  registerPlugin: () => bridge,
}));
import {
  scanAttendanceTag,
  scannedAttendanceKey,
} from "../member-client/src/attendanceNfc";
import {
  attendanceView,
  attendanceAccountId,
  mergeAttendanceQueues,
} from "../member-client/src/attendanceOffline";
import { attendanceEvent } from "../server/member-app/attendance";
vi.stubGlobal("location", { origin: "https://mullajigym.pages.dev" });
const key = "a".repeat(64),
  id = "d6f5d0cb-ed09-4f05-9b5e-b49c2330899e";
const event = {
  id,
  action: "check-in" as const,
  source: "MANUAL" as const,
  recordedAt: "2026-12-07T08:00:00.000Z",
  expectedLatestId: null,
  expectedOpenId: null,
};
describe("attendance capture and scanner", () => {
  it("keeps the original fitness owner when its login is linked to staff", () => {
    expect(attendanceAccountId({ id: "3", role: "member" })).toBe("3");
    expect(
      attendanceAccountId({
        id: "1",
        role: "admin",
        hasMemberProfile: true,
        fitnessAccountId: "3",
      })
    ).toBe("3");
    expect(attendanceAccountId({ id: "4", role: "member" })).not.toBe("3");
  });
  it("preserves timestamps and review flags while merging former-login queues without duplicate sends", () => {
    const original = { event: { ...event } },
      flagged = { event: { ...event }, error: "Needs desk review" };
    const merged = mergeAttendanceQueues([original], [flagged]);
    expect(merged).toEqual([flagged]);
    expect(original).not.toHaveProperty("error");
    expect(merged[0].event.recordedAt).toBe(event.recordedAt);
    const collision = mergeAttendanceQueues(
      [original],
      [{ event: { ...event, source: "NFC", tagKey: key } }]
    );
    expect(collision).toHaveLength(2);
    expect(collision[1].error).toContain("different details");
  });
  it("requires an NFC key and rejects payload-selected member identities", () => {
    expect(attendanceEvent.safeParse(event).success).toBe(true);
    expect(attendanceEvent.safeParse({ ...event, source: "NFC" }).success).toBe(
      false
    );
    expect(attendanceEvent.safeParse({ ...event, memberId: 1 }).success).toBe(
      false
    );
  });
  it("native scanner accepts only the current club origin/path format", async () => {
    bridge.scan.mockResolvedValue({
      url: "https://mullajigym.pages.dev/attendance/tap/" + key,
    });
    expect(await scanAttendanceTag(new AbortController().signal)).toBe(key);
    expect(() =>
      scannedAttendanceKey("https://foreign.example/attendance/tap/" + key)
    ).toThrow();
    expect(() =>
      scannedAttendanceKey(
        "https://mullajigym.pages.dev/attendance/tap/" + key + "?member=2"
      )
    ).toThrow();
  });
  it("scanner cancellation stops native reading and does not create attendance", async () => {
    let done: (value: { url: string }) => void;
    bridge.scan.mockImplementation(
      () =>
        new Promise(resolve => {
          done = resolve;
        })
    );
    const controller = new AbortController(),
      pending = scanAttendanceTag(controller.signal);
    bridge.cancel.mockResolvedValue(undefined);
    controller.abort();
    expect(bridge.cancel).toHaveBeenCalled();
    done!({ url: "https://mullajigym.pages.dev/attendance/tap/" + key });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("offline check-in/out overlays preserve captured times without changing server snapshots", () => {
    const cache = {
      user: { id: "1" },
      active: true,
      verifiedAt: 1,
      visits: [],
      queue: [
        { event },
        {
          event: {
            ...event,
            id: "b",
            action: "check-out" as const,
            recordedAt: "2026-12-07T09:00:00.000Z",
            parentId: id,
          },
        },
      ],
    };
    const view = attendanceView(cache);
    expect(view).toHaveLength(1);
    expect(view[0]).toMatchObject({
      checkIn: event.recordedAt,
      checkOut: "2026-12-07T09:00:00.000Z",
      source: "PENDING",
    });
    expect(cache.visits).toEqual([]);
  });
  it("a conflicted event never projects itself or dependent entries as recorded", () => {
    expect(
      attendanceView({
        user: {},
        active: true,
        verifiedAt: 1,
        visits: [],
        queue: [{ event, error: "changed elsewhere" }],
      })
    ).toEqual([]);
  });
});
