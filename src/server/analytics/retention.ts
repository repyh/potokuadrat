import "server-only";

export const DEFAULT_ANALYTICS_RETENTION_MONTHS = 12;

/**
 * Parses `ANALYTICS_RETENTION_MONTHS` from the environment, falling back to 12 months
 * when unset or not a positive integer.
 */
export function getAnalyticsRetentionMonths(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.ANALYTICS_RETENTION_MONTHS?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return DEFAULT_ANALYTICS_RETENTION_MONTHS;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : DEFAULT_ANALYTICS_RETENTION_MONTHS;
}

/**
 * Computes the UTC cutoff timestamp `retentionMonths` before `now`, clamping end-of-month
 * days instead of overflowing into the following month.
 */
export function analyticsRetentionCutoff(
  retentionMonths: number,
  now: Date = new Date(),
): Date {
  if (!Number.isInteger(retentionMonths) || retentionMonths < 1) {
    throw new Error(
      `Analytics retention months must be a positive integer, received ${retentionMonths}.`,
    );
  }

  const targetYear = now.getUTCFullYear();
  const targetMonthIndex = now.getUTCMonth() - retentionMonths;
  const maxDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const day = Math.min(now.getUTCDate(), maxDay);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonthIndex,
      day,
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds(),
      now.getUTCMilliseconds(),
    ),
  );
}
