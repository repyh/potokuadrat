import "server-only";

import type { AnalyticsCleanupRepository } from "@/server/analytics/repository";
import {
  analyticsRetentionCutoff,
  getAnalyticsRetentionMonths,
} from "@/server/analytics/retention";

export interface CleanupDeps {
  analytics: Pick<AnalyticsCleanupRepository, "pruneOlderThan">;
  enforceCacheLimits: () => Promise<number>;
  now?: () => Date;
  retentionMonths?: number;
}

export interface CleanupResult {
  cutoff: Date;
  retentionMonths: number;
  viewEventsDeleted: number;
  downloadEventsDeleted: number;
  cacheFilesRemoved: number;
}

/**
 * Prunes expired analytics rows and trims the disk thumbnail cache to its configured
 * caps. Safe and idempotent to run repeatedly on a schedule.
 */
export async function runCleanup(deps: CleanupDeps): Promise<CleanupResult> {
  const now = deps.now?.() ?? new Date();
  const retentionMonths = deps.retentionMonths ?? getAnalyticsRetentionMonths();
  const cutoff = analyticsRetentionCutoff(retentionMonths, now);

  const pruned = await deps.analytics.pruneOlderThan(cutoff);
  const cacheFilesRemoved = await deps.enforceCacheLimits();

  return {
    cutoff,
    retentionMonths,
    viewEventsDeleted: pruned.viewEventsDeleted,
    downloadEventsDeleted: pruned.downloadEventsDeleted,
    cacheFilesRemoved,
  };
}
