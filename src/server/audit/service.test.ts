import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuditRepository } from "./repository";
import { getAuditRetentionMonths } from "./retention";
import {
  createAuditService,
  DEFAULT_AUDIT_LIMIT,
  MAX_AUDIT_LIMIT,
  rangeCutoff,
  safeRecordAudit,
} from "./service";
import type { AuditEventRecord } from "./types";
import { parseAuditExportParams, parseAuditQueryParams } from "./validation";

const NOW = new Date("2026-11-30T12:00:00.000Z");

const sampleRow: AuditEventRecord = {
  id: "evt-1",
  actorUserId: "user-1",
  actorEmail: "admin@example.com",
  category: "privacy",
  action: "organization.strip_metadata.updated",
  targetType: "organization",
  targetId: "org-1",
  targetLabel: "Potokuadrat",
  scope: "organization",
  beforeValue: "enabled",
  afterValue: "disabled",
  affectedCount: 2,
  metadata: { affectedShareCount: 2 },
  createdAt: new Date("2026-11-29T12:00:00.000Z"),
};

function makeRepository(overrides: Partial<AuditRepository> = {}): AuditRepository {
  return {
    record: vi.fn(async () => sampleRow),
    query: vi.fn(async () => ({ rows: [sampleRow], total: 1 })),
    listForExport: vi.fn(async () => [sampleRow]),
    pruneOlderThan: vi.fn(async () => 0),
    ...overrides,
  };
}

describe("audit query validation", () => {
  it("accepts empty and valid query params", () => {
    expect(parseAuditQueryParams(new URLSearchParams())).toEqual({
      ok: true,
      data: { category: undefined, range: undefined, page: undefined, limit: undefined },
    });

    expect(
      parseAuditQueryParams(
        new URLSearchParams("category=share_access&range=30d&page=2&limit=50"),
      ),
    ).toEqual({
      ok: true,
      data: { category: "share_access", range: "30d", page: 2, limit: 50 },
    });
  });

  it("rejects invalid category, range, page, or limit", () => {
    expect(parseAuditQueryParams(new URLSearchParams("category=bogus")).ok).toBe(false);
    expect(parseAuditQueryParams(new URLSearchParams("range=14d")).ok).toBe(false);
    expect(parseAuditQueryParams(new URLSearchParams("page=0")).ok).toBe(false);
    expect(parseAuditQueryParams(new URLSearchParams("page=abc")).ok).toBe(false);
    expect(parseAuditQueryParams(new URLSearchParams("limit=-5")).ok).toBe(false);
    expect(parseAuditExportParams(new URLSearchParams("category=invalid")).ok).toBe(false);
    expect(parseAuditExportParams(new URLSearchParams("range=bad")).ok).toBe(false);
  });
});

describe("audit service", () => {
  it("computes range cutoffs for 7d, 30d, 90d, and all", () => {
    expect(rangeCutoff("7d", NOW)?.toISOString()).toBe("2026-11-23T12:00:00.000Z");
    expect(rangeCutoff("30d", NOW)?.toISOString()).toBe("2026-10-31T12:00:00.000Z");
    expect(rangeCutoff("90d", NOW)?.toISOString()).toBe("2026-09-01T12:00:00.000Z");
    expect(rangeCutoff("all", NOW)).toBeUndefined();
    expect(rangeCutoff(undefined, NOW)).toBeUndefined();
  });

  it("clamps page and limit and maps rows into AuditLogPage", async () => {
    const repo = makeRepository();
    const service = createAuditService({ repository: repo, now: () => NOW });

    const defaultPage = await service.query();
    expect(repo.query).toHaveBeenLastCalledWith({
      category: undefined,
      since: undefined,
      offset: 0,
      limit: DEFAULT_AUDIT_LIMIT,
    });
    expect(defaultPage).toEqual({
      events: [
        {
          id: "evt-1",
          createdAt: "2026-11-29T12:00:00.000Z",
          actorUserId: "user-1",
          actorEmail: "admin@example.com",
          category: "privacy",
          action: "organization.strip_metadata.updated",
          targetType: "organization",
          targetId: "org-1",
          targetLabel: "Potokuadrat",
          scope: "organization",
          beforeValue: "enabled",
          afterValue: "disabled",
          affectedCount: 2,
        },
      ],
      total: 1,
      page: 1,
      limit: DEFAULT_AUDIT_LIMIT,
    });

    const clamped = await service.query({
      category: "privacy",
      range: "7d",
      page: 0,
      limit: 500,
    });
    expect(repo.query).toHaveBeenLastCalledWith({
      category: "privacy",
      since: new Date("2026-11-23T12:00:00.000Z"),
      offset: 0,
      limit: MAX_AUDIT_LIMIT,
    });
    expect(clamped.page).toBe(1);
    expect(clamped.limit).toBe(MAX_AUDIT_LIMIT);
  });

  it("exports filtered events as RFC 4180 CSV", async () => {
    const repo = makeRepository();
    const service = createAuditService({ repository: repo, now: () => NOW });

    const csv = await service.exportCsv({ category: "privacy", range: "30d" });
    expect(repo.listForExport).toHaveBeenCalledWith({
      category: "privacy",
      since: new Date("2026-10-31T12:00:00.000Z"),
    });
    expect(csv).toContain("organization.strip_metadata.updated");
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("swallows unexpected writer errors inside safeRecordAudit", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      safeRecordAudit(
        {
          record: vi.fn(async () => {
            throw new Error("db unavailable");
          }),
        },
        {
          category: "privacy",
          action: "organization.strip_metadata.updated",
          targetType: "organization",
          targetLabel: "Atelier",
        },
      ),
    ).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});

describe("getAuditRetentionMonths", () => {
  const originalAnalytics = process.env.ANALYTICS_RETENTION_MONTHS;
  const originalAudit = process.env.AUDIT_RETENTION_MONTHS;

  afterEach(() => {
    if (originalAnalytics === undefined) {
      delete process.env.ANALYTICS_RETENTION_MONTHS;
    } else {
      process.env.ANALYTICS_RETENTION_MONTHS = originalAnalytics;
    }
    if (originalAudit === undefined) {
      delete process.env.AUDIT_RETENTION_MONTHS;
    } else {
      process.env.AUDIT_RETENTION_MONTHS = originalAudit;
    }
  });

  it("prefers positive AUDIT_RETENTION_MONTHS and otherwise falls back to ANALYTICS_RETENTION_MONTHS", () => {
    expect(getAuditRetentionMonths({ AUDIT_RETENTION_MONTHS: "18", ANALYTICS_RETENTION_MONTHS: "6" })).toBe(18);
    expect(getAuditRetentionMonths({ AUDIT_RETENTION_MONTHS: "invalid", ANALYTICS_RETENTION_MONTHS: "6" })).toBe(6);
    expect(getAuditRetentionMonths({ ANALYTICS_RETENTION_MONTHS: "9" })).toBe(9);
    expect(getAuditRetentionMonths({})).toBe(12);
  });
});
