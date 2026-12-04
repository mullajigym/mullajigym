import { describe, expect, it } from "vitest";
import {
  firstMonthlyDue,
  monthDue,
  monthlyStartOffset,
} from "../../shared/gym";

describe("First-month-included monthly schedule", () => {
  it("starts in the month after joining, including a year rollover", () => {
    expect(firstMonthlyDue("2026-12-03", "2026-12-03")).toBe("2027-01-03");
    expect(firstMonthlyDue("2026-12-03", "2026-12-20")).toBe("2027-01-20");
  });
  it("honors an existing later due date rather than skipping another month", () => {
    expect(monthlyStartOffset("2026-12-03", "2027-01-10")).toBe(0);
    expect(firstMonthlyDue("2026-12-03", "2027-01-10")).toBe("2027-01-10");
  });
  it("advances older legacy anchors beyond the joining month", () => {
    expect(monthlyStartOffset("2026-12-03", "2026-10-05")).toBe(3);
    expect(firstMonthlyDue("2026-12-03", "2026-10-05")).toBe("2027-01-05");
  });
  it("clamps February without changing the original 31st-of-month anchor", () => {
    const start = monthlyStartOffset("2027-01-31", "2027-01-31");
    expect(monthDue("2027-01-31", start)).toBe("2027-02-28");
    expect(monthDue("2027-01-31", start + 1)).toBe("2027-03-31");
    expect(firstMonthlyDue("2028-01-31", "2028-01-31")).toBe("2028-02-29");
  });
});
