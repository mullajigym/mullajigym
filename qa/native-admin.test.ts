import { describe, expect, it } from "vitest";
import { memberMatches, pendingFeeWhatsApp } from "../shared/member-contact";
import { billInput, decodeBill } from "../server/gym/expense-bills";
describe("administrator member and bill helpers", () => {
  it("matches mixed case, surrounding spaces, padded IDs and phone separators", () => {
    expect(memberMatches("qUsAi", "QUSAI Hasan")).toBe(true);
    expect(memberMatches(" GF-0012 ", "GF-0012")).toBe(true);
    expect(memberMatches("98765 43210", "+91 (98765)-43210")).toBe(true);
    expect(memberMatches("unrelated", "Qusai Hasan")).toBe(false);
  });
  it("WhatsApp reminder uses the actual outstanding paise amount and saved number, without sending", () => {
    const url = new URL(
      pendingFeeWhatsApp("Fictional Ali", "9876543210", 125050)!
    );
    expect(url.origin + url.pathname).toBe("https://wa.me/919876543210");
    expect(url.searchParams.get("text")).toContain("₹1,250.50");
    expect(url.searchParams.get("text")).toContain("Fictional Ali");
    expect(pendingFeeWhatsApp("Fictional", "123", 100)).toBeNull();
    expect(pendingFeeWhatsApp("Fictional", "9876543210", 0)).toBeNull();
  });
  it("bill validation rejects traversal names, malformed base64, oversized and mismatched files", () => {
    const input = {
      expenseId: 1,
      filename: "bill.pdf",
      mediaType: "application/pdf" as const,
      base64: Buffer.from("%PDF-1.4\nFictional test").toString("base64"),
      expectedHash: null,
    };
    expect(decodeBill(billInput.parse(input)).content.length).toBeGreaterThan(
      0
    );
    expect(
      billInput.safeParse({ ...input, filename: "../bill.pdf" }).success
    ).toBe(false);
    expect(billInput.safeParse({ ...input, base64: "bad!!!!" }).success).toBe(
      false
    );
    expect(() =>
      decodeBill({
        ...input,
        base64: Buffer.from("<script>fake</script>").toString("base64"),
      })
    ).toThrow();
    expect(() =>
      decodeBill({
        ...input,
        base64: Buffer.alloc(2097153, 37).toString("base64"),
      })
    ).toThrow();
  });
});
