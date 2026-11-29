import "server-only";

import type { AnalyticsCleanupRepository } from "@/server/analytics/repository";
import {
  analyticsRetentionCutoff,
  getAnalyticsRetentionMonths,
} from "@/server/analytics/retention";
import { getAuditRetentionMonths } from "@/server/audit/retention";
import type { AuditCleanupRepository } from "@/server/audit/types";

export interface CleanupDeps {
  analytics: Pick<AnalyticsCleanupRepository, "pruneOlderThan">;
  audit?: Pick<AuditCleanupRepository, "pruneOlderThan">;
  enforceCacheLimits: () => Promise<number>;
  now?: () => Date;
  retentionMonths?: number;
  auditRetentionMonths?: number;
}

export interface CleanupResult {
  cutoff: Date;
  retentionMonths: number;
  auditCutoff: Date;
  auditRetentionMonths: number;
  viewEventsDeleted: number;
  downloadEventsDeleted: number;
  auditEventsDeleted: number;
  cacheFilesRemoved: number;
}

/**
 * Prunes expired analytics and audit rows and trims the disk thumbnail cache to its
 * configured caps. Safe and idempotent to run repeatedly on a schedule.
 */
export async function runCleanup(deps: CleanupDeps): Promise<CleanupResult> {
  const now = deps.now?.() ?? new Date();
  const retentionMonths = deps.retentionMonths ?? getAnalyticsRetentionMonths();
  const cutoff = analyticsRetentionCutoff(retentionMonths, now);
  const auditRetentionMonths =
    deps.auditRetentionMonths ?? deps.retentionMonths ?? getAuditRetentionMonths();
  const auditCutoff = analyticsRetentionCutoff(auditRetentionMonths, now);

  const pruned = await deps.analytics.pruneOlderThan(cutoff);
  const auditEventsDeleted = deps.audit ? await deps.audit.pruneOlderThan(auditCutoff) : 0;
  const cacheFilesRemoved = await deps.enforceCacheLimits();

  return {
    cutoff,
    retentionMonths,
    auditCutoff,
    auditRetentionMonths,
    viewEventsDeleted: pruned.viewEventsDeleted,
    downloadEventsDeleted: pruned.downloadEventsDeleted,
    auditEventsDeleted,
    cacheFilesRemoved,
  };
}
