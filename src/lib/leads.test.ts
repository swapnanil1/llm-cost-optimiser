import { beforeEach, describe, expect, it } from "vitest";

import {
  __resetLeadsState,
  checkLeadRateLimit,
  getLeads,
  recordLead,
  validateLeadInput,
} from "@/lib/leads";

beforeEach(() => {
  __resetLeadsState();
});

describe("validateLeadInput", () => {
  it("accepts valid emails and both kinds, normalising the email", () => {
    const result = validateLeadInput("  Alice@Example.com ", "meterline");
    expect(result).toEqual({
      ok: true,
      email: "alice@example.com",
      kind: "meterline",
    });
    expect(validateLeadInput("bob@example.org", "price-drop")).toEqual({
      ok: true,
      email: "bob@example.org",
      kind: "price-drop",
    });
  });

  it("rejects missing or malformed emails", () => {
    expect(validateLeadInput(undefined, "meterline").ok).toBe(false);
    expect(validateLeadInput("   ", "meterline").ok).toBe(false);
    expect(validateLeadInput("not-an-email", "meterline").ok).toBe(false);
    expect(validateLeadInput("a@b", "meterline").ok).toBe(false);
  });

  it("rejects unknown signup kinds", () => {
    const result = validateLeadInput("alice@example.com", "newsletter");
    expect(result.ok).toBe(false);
  });
});

describe("checkLeadRateLimit", () => {
  it("allows up to 10 submissions per IP per window, then blocks", () => {
    const ip = "203.0.113.7";
    const start = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) {
      expect(checkLeadRateLimit(ip, start + i)).toBe(true);
    }
    expect(checkLeadRateLimit(ip, start + 11)).toBe(false);
  });

  it("unblocks once the window passes and tracks IPs separately", () => {
    const ip = "203.0.113.7";
    const start = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) checkLeadRateLimit(ip, start + i);
    expect(checkLeadRateLimit(ip, start)).toBe(false);
    expect(checkLeadRateLimit(ip, start + 10 * 60 * 1000)).toBe(true);
    expect(checkLeadRateLimit("198.51.100.9", start)).toBe(true);
  });
});

describe("recordLead", () => {
  it("stores the lead and ignores duplicate email+kind pairs", () => {
    const stored = recordLead({ email: "alice@example.com", kind: "meterline" });
    expect(stored).not.toBeNull();
    expect(stored?.email).toBe("alice@example.com");
    expect(Date.parse(stored?.createdAt ?? "")).not.toBeNaN();

    expect(recordLead({ email: "alice@example.com", kind: "meterline" })).toBeNull();
    // Same email, different kind → allowed.
    expect(
      recordLead({ email: "alice@example.com", kind: "price-drop" }),
    ).not.toBeNull();
    expect(getLeads()).toHaveLength(2);
  });
});