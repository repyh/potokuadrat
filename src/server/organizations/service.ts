import "server-only";

import type { OrganizationSettings, OrganizationSettingsInput } from "@/contracts/admin";
import { getAnalyticsRetentionMonths } from "@/server/analytics/retention";
import { safeRecordAudit } from "@/server/audit/service";
import type { AuditActor, AuditWriter } from "@/server/audit/types";

import type { OrganizationRecord, OrganizationRepository } from "./repository";

export interface OrganizationService {
  get(): Promise<OrganizationSettings>;
  update(input: OrganizationSettingsInput, actor?: AuditActor): Promise<OrganizationSettings>;
}

function toSettings(row: OrganizationRecord): OrganizationSettings {
  return {
    name: row.name,
    title: row.title,
    logo: row.logo,
    accent: row.accent,
    footerEnabled: row.footerEnabled,
    stripMetadata: row.stripMetadata,
    analyticsRetentionMonths: getAnalyticsRetentionMonths(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function formatStripMetadata(enabled: boolean): string {
  return enabled ? "enabled" : "disabled";
}

export function createOrganizationService(deps: {
  repository: OrganizationRepository;
  audit?: AuditWriter;
}): OrganizationService {
  return {
    async get() {
      return toSettings(await deps.repository.ensure());
    },

    async update(input, actor) {
      const previous = await deps.repository.get();
      const beforeStripMetadata = previous ? previous.stripMetadata : true;
      const updated = await deps.repository.update(input);

      if (beforeStripMetadata !== updated.stripMetadata) {
        const affectedCount = deps.repository.countInheritingShares
          ? await deps.repository.countInheritingShares()
          : null;

        await safeRecordAudit(deps.audit, {
          actor,
          category: "privacy",
          action: "organization.strip_metadata.updated",
          targetType: "organization",
          targetId: updated.id,
          targetLabel: updated.name,
          scope: "organization",
          beforeValue: formatStripMetadata(beforeStripMetadata),
          afterValue: formatStripMetadata(updated.stripMetadata),
          affectedCount,
          metadata: {
            beforeStripMetadata,
            afterStripMetadata: updated.stripMetadata,
            affectedShareCount: affectedCount,
          },
        });
      }

      return toSettings(updated);
    },
  };
}
