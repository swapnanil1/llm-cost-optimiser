import { beforeEach, describe, expect, it } from "vitest";

import {
  __resetLeadsState,
  checkLeadRateLimit,
  validateLeadInput,
} from "@/lib/leads";

beforeEach(() => {
  __resetLeadsState();
});

describe("validateLeadInput", () => {
  it("accepts valid emails and all kinds, normalising the email", () => {
    const result = validateLeadInput("  Alice@Example.com ", "meterline");
    expect(result).toEqual({
      ok: true,
      email: "alice@example.com",
      kind: "meterline",
      company: null,
      role: null,
      spendBand: null,
    });
    expect(validateLeadInput("bob@example.org", "price-drop")).toMatchObject({
      ok: true,
      email: "bob@example.org",
      kind: "price-drop",
    });
    // Phase 2 adds the report-request kind (save-by-email CTA).
    expect(
      validateLeadInput("carol@example.org", "report-request"),
    ).toMatchObject({ ok: true, kind: "report-request" });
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

  it("accepts and trims the optional company, role and spend band", () => {
    const result = validateLeadInput("alice@example.com", "meterline", {
      company: "  Acme Inc ",
      role: " CTO ",
      spendBand: " 1k-10k ",
    });
    expect(result).toEqual({
      ok: true,
      email: "alice@example.com",
      kind: "meterline",
      company: "Acme Inc",
      role: "CTO",
      spendBand: "1k-10k",
    });
  });

  it("treats blank optional fields as absent", () => {
    const result = validateLeadInput("alice@example.com", "meterline", {
      company: "   ",
      role: "",
      spendBand: undefined,
    });
    expect(result).toEqual({
      ok: true,
      email: "alice@example.com",
      kind: "meterline",
      company: null,
      role: null,
      spendBand: null,
    });
  });

  it("rejects non-string or oversized optional fields", () => {
    const base = (extra: Record<string, unknown>) =>
      validateLeadInput("alice@example.com", "meterline", extra);
    expect(base({ company: 42 }).ok).toBe(false);
    expect(base({ role: {} }).ok).toBe(false);
    expect(base({ spendBand: "x".repeat(61) }).ok).toBe(false);
    expect(base({ company: "x".repeat(201) }).ok).toBe(false);
    expect(base({ role: "x".repeat(121) }).ok).toBe(false);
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
