import { afterEach, describe, expect, it, vi } from "vitest";

import { runCleanup } from "./cleanup";

describe("runCleanup", () => {
  const originalRetention = process.env.ANALYTICS_RETENTION_MONTHS;
  const originalAuditRetention = process.env.AUDIT_RETENTION_MONTHS;

  afterEach(() => {
    if (originalRetention === undefined) {
      delete process.env.ANALYTICS_RETENTION_MONTHS;
    } else {
      process.env.ANALYTICS_RETENTION_MONTHS = originalRetention;
    }
    if (originalAuditRetention === undefined) {
      delete process.env.AUDIT_RETENTION_MONTHS;
    } else {
      process.env.AUDIT_RETENTION_MONTHS = originalAuditRetention;
    }
  });

  it("prunes analytics and audit events using ANALYTICS_RETENTION_MONTHS and enforces cache limits", async () => {
    process.env.ANALYTICS_RETENTION_MONTHS = "6";
    delete process.env.AUDIT_RETENTION_MONTHS;
    const now = new Date("2026-11-29T03:00:00.000Z");
    const pruneOlderThan = vi.fn(async () => ({
      viewEventsDeleted: 14,
      downloadEventsDeleted: 3,
    }));
    const pruneAuditOlderThan = vi.fn(async () => 9);
    const enforceCacheLimits = vi.fn(async () => 7);

    const result = await runCleanup({
      analytics: { pruneOlderThan },
      audit: { pruneOlderThan: pruneAuditOlderThan },
      enforceCacheLimits,
      now: () => now,
    });

    const expectedCutoff = new Date("2026-05-29T03:00:00.000Z");
    expect(pruneOlderThan).toHaveBeenCalledWith(expectedCutoff);
    expect(pruneAuditOlderThan).toHaveBeenCalledWith(expectedCutoff);
    expect(enforceCacheLimits).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      cutoff: expectedCutoff,
      retentionMonths: 6,
      auditCutoff: expectedCutoff,
      auditRetentionMonths: 6,
      viewEventsDeleted: 14,
      downloadEventsDeleted: 3,
      auditEventsDeleted: 9,
      cacheFilesRemoved: 7,
    });
  });

  it("respects AUDIT_RETENTION_MONTHS when separately configured", async () => {
    process.env.ANALYTICS_RETENTION_MONTHS = "6";
    process.env.AUDIT_RETENTION_MONTHS = "18";
    const now = new Date("2026-11-29T03:00:00.000Z");
    const pruneOlderThan = vi.fn(async () => ({
      viewEventsDeleted: 1,
      downloadEventsDeleted: 0,
    }));
    const pruneAuditOlderThan = vi.fn(async () => 4);

    const result = await runCleanup({
      analytics: { pruneOlderThan },
      audit: { pruneOlderThan: pruneAuditOlderThan },
      enforceCacheLimits: vi.fn(async () => 0),
      now: () => now,
    });

    expect(pruneOlderThan).toHaveBeenCalledWith(new Date("2026-05-29T03:00:00.000Z"));
    expect(pruneAuditOlderThan).toHaveBeenCalledWith(new Date("2025-05-29T03:00:00.000Z"));
    expect(result.auditRetentionMonths).toBe(18);
    expect(result.auditEventsDeleted).toBe(4);
  });

  it("is idempotent across repeated invocations with zero remaining expired items", async () => {
    delete process.env.ANALYTICS_RETENTION_MONTHS;
    delete process.env.AUDIT_RETENTION_MONTHS;
    const now = new Date("2026-11-29T03:00:00.000Z");
    const pruneOlderThan = vi
      .fn()
      .mockResolvedValueOnce({ viewEventsDeleted: 5, downloadEventsDeleted: 2 })
      .mockResolvedValueOnce({ viewEventsDeleted: 0, downloadEventsDeleted: 0 });
    const pruneAuditOlderThan = vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(0);
    const enforceCacheLimits = vi.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(0);

    const first = await runCleanup({
      analytics: { pruneOlderThan },
      audit: { pruneOlderThan: pruneAuditOlderThan },
      enforceCacheLimits,
      now: () => now,
    });
    const second = await runCleanup({
      analytics: { pruneOlderThan },
      audit: { pruneOlderThan: pruneAuditOlderThan },
      enforceCacheLimits,
      now: () => now,
    });

    const expectedCutoff = new Date("2025-11-29T03:00:00.000Z");
    expect(first.retentionMonths).toBe(12);
    expect(first.viewEventsDeleted).toBe(5);
    expect(first.auditEventsDeleted).toBe(3);
    expect(second).toEqual({
      cutoff: expectedCutoff,
      retentionMonths: 12,
      auditCutoff: expectedCutoff,
      auditRetentionMonths: 12,
      viewEventsDeleted: 0,
      downloadEventsDeleted: 0,
      auditEventsDeleted: 0,
      cacheFilesRemoved: 0,
    });
  });
});
