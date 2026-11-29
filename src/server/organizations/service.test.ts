import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrganizationRecord, OrganizationRepository } from "./repository";
import { createOrganizationService } from "./service";

const now = new Date("2026-11-15T10:00:00Z");
const row: OrganizationRecord = {
  id: "org-1",
  name: "Studio",
  title: "Studio Gallery",
  logo: null,
  accent: "#3366ff",
  footerEnabled: true,
  stripMetadata: true,
  updatedAt: now,
};

function repository(overrides: Partial<OrganizationRepository> = {}): OrganizationRepository {
  return {
    get: vi.fn(async () => row),
    ensure: vi.fn(async () => row),
    update: vi.fn(async () => row),
    ...overrides,
  };
}

describe("organization service", () => {
  const originalRetention = process.env.ANALYTICS_RETENTION_MONTHS;

  afterEach(() => {
    if (originalRetention === undefined) {
      delete process.env.ANALYTICS_RETENTION_MONTHS;
    } else {
      process.env.ANALYTICS_RETENTION_MONTHS = originalRetention;
    }
  });

  it("returns the stored settings with ISO timestamps and default retention", async () => {
    delete process.env.ANALYTICS_RETENTION_MONTHS;
    const service = createOrganizationService({ repository: repository() });

    expect(await service.get()).toEqual({
      name: "Studio",
      title: "Studio Gallery",
      logo: null,
      accent: "#3366ff",
      footerEnabled: true,
      stripMetadata: true,
      analyticsRetentionMonths: 12,
      updatedAt: now.toISOString(),
    });
  });

  it("parses positive ANALYTICS_RETENTION_MONTHS and falls back to 12 on invalid values", async () => {
    const service = createOrganizationService({ repository: repository() });

    process.env.ANALYTICS_RETENTION_MONTHS = " 24 ";
    expect((await service.get()).analyticsRetentionMonths).toBe(24);

    for (const invalid of ["", "0", "-6", "12months", "3.5", "abc"]) {
      process.env.ANALYTICS_RETENTION_MONTHS = invalid;
      expect((await service.get()).analyticsRetentionMonths, invalid).toBe(12);
    }
  });

  it("creates the default organization when none exists", async () => {
    const ensure = vi.fn(async () => row);
    const service = createOrganizationService({ repository: repository({ ensure }) });

    await service.get();

    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it("passes the update through and maps the result", async () => {
    const update = vi.fn(async () => ({
      ...row,
      name: "New Name",
      stripMetadata: false,
      updatedAt: new Date("2026-11-16T10:00:00Z"),
    }));
    const service = createOrganizationService({ repository: repository({ update }) });

    const settings = await service.update({ name: "New Name", stripMetadata: false });

    expect(update).toHaveBeenCalledWith({ name: "New Name", stripMetadata: false });
    expect(settings.name).toBe("New Name");
    expect(settings.stripMetadata).toBe(false);
    expect(settings.updatedAt).toBe("2026-11-16T10:00:00.000Z");
  });

  it("records a privacy audit event with affected share count when stripMetadata changes", async () => {
    const update = vi.fn(async () => ({
      ...row,
      stripMetadata: false,
      updatedAt: new Date("2026-11-16T10:00:00Z"),
    }));
    const countInheritingShares = vi.fn(async () => 4);
    const record = vi.fn(async () => {});
    const service = createOrganizationService({
      repository: repository({ update, countInheritingShares }),
      audit: { record },
    });

    await service.update(
      { name: "Studio", stripMetadata: false },
      { userId: "admin-1", email: "admin@example.com" },
    );

    expect(countInheritingShares).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      actor: { userId: "admin-1", email: "admin@example.com" },
      category: "privacy",
      action: "organization.strip_metadata.updated",
      targetType: "organization",
      targetId: "org-1",
      targetLabel: "Studio",
      scope: "organization",
      beforeValue: "enabled",
      afterValue: "disabled",
      affectedCount: 4,
      metadata: {
        beforeStripMetadata: true,
        afterStripMetadata: false,
        affectedShareCount: 4,
      },
    });
  });

  it("does not record a privacy audit event when stripMetadata is unchanged", async () => {
    const update = vi.fn(async () => ({
      ...row,
      name: "Renamed Studio",
    }));
    const countInheritingShares = vi.fn(async () => 4);
    const record = vi.fn(async () => {});
    const service = createOrganizationService({
      repository: repository({ update, countInheritingShares }),
      audit: { record },
    });

    await service.update(
      { name: "Renamed Studio", stripMetadata: true },
      { userId: "admin-1", email: "admin@example.com" },
    );

    expect(countInheritingShares).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
});
