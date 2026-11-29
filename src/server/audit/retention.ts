import "server-only";

import { getAnalyticsRetentionMonths } from "@/server/analytics/retention";

/**
 * Parses `AUDIT_RETENTION_MONTHS` when explicitly configured as a positive integer,
 * otherwise falls back to `ANALYTICS_RETENTION_MONTHS` (default 12 months).
 */
export function getAuditRetentionMonths(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.AUDIT_RETENTION_MONTHS?.trim();
  if (raw && /^\d+$/.test(raw)) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return getAnalyticsRetentionMonths(env);
}
