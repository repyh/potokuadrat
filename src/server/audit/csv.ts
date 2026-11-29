import type { AuditEventSummary } from "@/contracts/audit";

export const AUDIT_CSV_HEADERS = [
  "id",
  "created_at",
  "category",
  "action",
  "actor_email",
  "actor_user_id",
  "target_type",
  "target_id",
  "target_label",
  "scope",
  "before_value",
  "after_value",
  "affected_count",
] as const;

/**
 * Matches spreadsheet formula-injection prefixes: a leading tab/CR, or optional
 * leading whitespace followed by `=`, `+`, `-`, or `@`.
 */
const FORMULA_PREFIX = /^(?:[\t\r]|\s*[=+\-@])/;

/**
 * Neutralizes CSV/spreadsheet formula injection by prefixing dangerous values
 * with a leading single quote (`'`) before RFC 4180 quoting.
 */
export function neutralizeFormulaCell(value: string): string {
  if (value.length === 0) {
    return "";
  }
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

/**
 * Serializes one cell to RFC 4180 CSV with formula-injection neutralization.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }

  const safe = neutralizeFormulaCell(String(value));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serializes audit event summaries to RFC 4180 CSV (CRLF line endings).
 */
export function serializeAuditEventsCsv(events: readonly AuditEventSummary[]): string {
  const lines: string[] = [AUDIT_CSV_HEADERS.join(",")];

  for (const event of events) {
    lines.push(
      [
        event.id,
        event.createdAt,
        event.category,
        event.action,
        event.actorEmail,
        event.actorUserId,
        event.targetType,
        event.targetId,
        event.targetLabel,
        event.scope,
        event.beforeValue,
        event.afterValue,
        event.affectedCount,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }

  return `${lines.join("\r\n")}\r\n`;
}
