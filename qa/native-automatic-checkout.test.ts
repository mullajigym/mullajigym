import { describe, expect, it } from "vitest";
import {
  automaticCheckoutAt,
  dueAutomaticCheckout,
  attendedOnDay,
  attendanceDayBounds,
} from "../shared/automatic-checkout";
import { attendanceView } from "../member-client/src/attendanceOffline";

const start = "2026-12-09T08:00:00.000Z";
const deadline = "2026-12-09T09:30:00.000Z";
describe("ninety-minute automatic checkout", () => {
  it("allows one daily session using India midnight, independently of phone timezone", () => {
    const visit = {
      id: 1,
      checkIn: "2026-12-09T18:20:00.000Z",
      checkOut: "2026-12-09T18:21:00.000Z",
    };
    expect(attendedOnDay([visit], "2026-12-09T18:29:59.999Z")).toBe(true);
    expect(attendedOnDay([visit], "2026-12-09T18:30:00.000Z")).toBe(false);
    expect(attendanceDayBounds(visit.checkIn)).toEqual({
      start: new Date("2026-12-08T18:30:00.000Z"),
      end: new Date("2026-12-09T18:30:00.000Z"),
    });
  });
  it("uses exactly ninety elapsed minutes, across midnight too", () => {
    expect(automaticCheckoutAt(start)).toBe(deadline);
    expect(automaticCheckoutAt("2026-12-09T23:30:00.000Z")).toBe(
      "2026-12-10T01:00:00.000Z"
    );
  });
  it("rejects an invalid check-in time", () => {
    expect(() => automaticCheckoutAt("invalid")).toThrow();
  });
  const visit = {
    id: 4,
    checkIn: start,
    checkOut: null,
    autoCheckoutAt: deadline,
  };
  it("does not close early, but is due at the exact boundary", () => {
    expect(dueAutomaticCheckout([visit], Date.parse(deadline) - 1)).toBeNull();
    expect(dueAutomaticCheckout([visit], Date.parse(deadline))).toEqual(visit);
  });
  it("keeps the original deadline after an offline restart hours later", () => {
    expect(
      dueAutomaticCheckout([visit], Date.parse(deadline) + 5 * 3600000)
        ?.autoCheckoutAt
    ).toBe(deadline);
  });
  it("never changes an earlier manual checkout or opts old history into the policy", () => {
    expect(
      dueAutomaticCheckout(
        [{ ...visit, checkOut: "2026-12-09T09:00:00.000Z" }],
        Infinity
      )
    ).toBeNull();
    expect(
      dueAutomaticCheckout(
        [{ id: 4, checkIn: start, checkOut: null }],
        Infinity
      )
    ).toBeNull();
  });
  it("ignores an invalid or changed automatic deadline", () => {
    expect(
      dueAutomaticCheckout([{ ...visit, autoCheckoutAt: "invalid" }], Infinity)
    ).toBeNull();
    expect(
      dueAutomaticCheckout([{ ...visit, autoCheckoutAt: start }], Infinity)
    ).toBeNull();
  });
  it("pending offline arrivals expose their ninety-minute deadline without mutating the snapshot", () => {
    const cache = {
      user: {},
      active: true,
      verifiedAt: 0,
      visits: [],
      queue: [
        {
          event: {
            id: "11111111-1111-4111-8111-111111111111",
            action: "check-in" as const,
            source: "MANUAL" as const,
            recordedAt: start,
            expectedLatestId: null,
            expectedOpenId: null,
            autoCheckoutMinutes: 90 as const,
          },
        },
      ],
    };
    expect(attendanceView(cache)[0].autoCheckoutAt).toBe(deadline);
    expect(cache.visits).toEqual([]);
  });
});
