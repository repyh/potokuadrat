import { describe, expect, it } from "vitest";

import { analyticsRetentionCutoff, getAnalyticsRetentionMonths } from "./retention";

describe("analytics retention", () => {
  it("parses positive ANALYTICS_RETENTION_MONTHS and falls back to 12", () => {
    expect(getAnalyticsRetentionMonths({})).toBe(12);
    expect(getAnalyticsRetentionMonths({ ANALYTICS_RETENTION_MONTHS: " 24 " })).toBe(24);
    for (const invalid of ["", "0", "-3", "12m", "1.5", "abc"]) {
      expect(getAnalyticsRetentionMonths({ ANALYTICS_RETENTION_MONTHS: invalid })).toBe(12);
    }
  });

  it("subtracts months in UTC without end-of-month overflow", () => {
    expect(analyticsRetentionCutoff(12, new Date("2026-11-29T16:00:00.000Z")).toISOString()).toBe(
      "2025-11-29T16:00:00.000Z",
    );
    expect(analyticsRetentionCutoff(1, new Date("2026-03-31T12:34:56.789Z")).toISOString()).toBe(
      "2026-02-28T12:34:56.789Z",
    );
    expect(analyticsRetentionCutoff(12, new Date("2024-02-29T00:00:00.000Z")).toISOString()).toBe(
      "2023-02-28T00:00:00.000Z",
    );
  });
});
