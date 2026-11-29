import { afterEach, describe, expect, it, vi } from "vitest";

import { runCleanup } from "./cleanup";

describe("runCleanup", () => {
  const originalRetention = process.env.ANALYTICS_RETENTION_MONTHS;

  afterEach(() => {
    if (originalRetention === undefined) {
      delete process.env.ANALYTICS_RETENTION_MONTHS;
    } else {
      process.env.ANALYTICS_RETENTION_MONTHS = originalRetention;
    }
  });

  it("prunes analytics using ANALYTICS_RETENTION_MONTHS and enforces cache limits", async () => {
    process.env.ANALYTICS_RETENTION_MONTHS = "6";
    const now = new Date("2026-11-29T03:00:00.000Z");
    const pruneOlderThan = vi.fn(async () => ({
      viewEventsDeleted: 14,
      downloadEventsDeleted: 3,
    }));
    const enforceCacheLimits = vi.fn(async () => 7);

    const result = await runCleanup({
      analytics: { pruneOlderThan },
      enforceCacheLimits,
      now: () => now,
    });

    expect(pruneOlderThan).toHaveBeenCalledWith(new Date("2026-05-29T03:00:00.000Z"));
    expect(enforceCacheLimits).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      cutoff: new Date("2026-05-29T03:00:00.000Z"),
      retentionMonths: 6,
      viewEventsDeleted: 14,
      downloadEventsDeleted: 3,
      cacheFilesRemoved: 7,
    });
  });

  it("is idempotent across repeated invocations with zero remaining expired items", async () => {
    delete process.env.ANALYTICS_RETENTION_MONTHS;
    const now = new Date("2026-11-29T03:00:00.000Z");
    const pruneOlderThan = vi
      .fn()
      .mockResolvedValueOnce({ viewEventsDeleted: 5, downloadEventsDeleted: 2 })
      .mockResolvedValueOnce({ viewEventsDeleted: 0, downloadEventsDeleted: 0 });
    const enforceCacheLimits = vi.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(0);

    const first = await runCleanup({
      analytics: { pruneOlderThan },
      enforceCacheLimits,
      now: () => now,
    });
    const second = await runCleanup({
      analytics: { pruneOlderThan },
      enforceCacheLimits,
      now: () => now,
    });

    expect(first.retentionMonths).toBe(12);
    expect(first.viewEventsDeleted).toBe(5);
    expect(second).toEqual({
      cutoff: new Date("2025-11-29T03:00:00.000Z"),
      retentionMonths: 12,
      viewEventsDeleted: 0,
      downloadEventsDeleted: 0,
      cacheFilesRemoved: 0,
    });
  });
});
