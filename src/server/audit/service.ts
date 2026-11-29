import "server-only";

import type {
  AuditEventSummary,
  AuditLogPage,
  AuditLogQuery,
  AuditRange,
} from "@/contracts/audit";

import { serializeAuditEventsCsv } from "./csv";
import type { AuditRepository } from "./repository";
import type { AuditEventRecord, AuditWriter, RecordAuditEventInput } from "./types";

export const DEFAULT_AUDIT_LIMIT = 25;
export const MAX_AUDIT_LIMIT = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuditServiceDeps {
  repository: AuditRepository;
  now?: () => Date;
}

export interface AuditService {
  record(input: RecordAuditEventInput): Promise<AuditEventSummary>;
  query(query?: AuditLogQuery): Promise<AuditLogPage>;
  exportCsv(query?: Pick<AuditLogQuery, "category" | "range">): Promise<string>;
}

export function rangeCutoff(range: AuditRange | undefined, now: Date): Date | undefined {
  switch (range) {
    case "7d":
      return new Date(now.getTime() - 7 * DAY_MS);
    case "30d":
      return new Date(now.getTime() - 30 * DAY_MS);
    case "90d":
      return new Date(now.getTime() - 90 * DAY_MS);
    case "all":
    case undefined:
      return undefined;
  }
}

export function toAuditEventSummary(row: AuditEventRecord): AuditEventSummary {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    actorUserId: row.actorUserId,
    actorEmail: row.actorEmail,
    category: row.category,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    targetLabel: row.targetLabel,
    scope: row.scope,
    beforeValue: row.beforeValue,
    afterValue: row.afterValue,
    affectedCount: row.affectedCount,
  };
}

/**
 * Best-effort audit writer helper used by domain services so an unexpected audit
 * logging failure does not crash a completed business operation, while remaining
 * a no-op when a unit test omits the optional audit dependency.
 */
export async function safeRecordAudit(
  audit: AuditWriter | undefined,
  input: RecordAuditEventInput,
): Promise<void> {
  if (!audit) {
    return;
  }

  try {
    await audit.record(input);
  } catch (error) {
    console.error(`[audit] failed to record ${input.category}/${input.action}:`, error);
  }
}

export function createAuditService(deps: AuditServiceDeps): AuditService {
  function now(): Date {
    return deps.now?.() ?? new Date();
  }

  return {
    async record(input) {
      const row = await deps.repository.record(input);
      return toAuditEventSummary(row);
    },

    async query(query = {}) {
      const page = Math.max(1, Math.trunc(query.page ?? 1));
      const limit = Math.min(
        MAX_AUDIT_LIMIT,
        Math.max(1, Math.trunc(query.limit ?? DEFAULT_AUDIT_LIMIT)),
      );
      const since = rangeCutoff(query.range, now());

      const { rows, total } = await deps.repository.query({
        category: query.category,
        since,
        offset: (page - 1) * limit,
        limit,
      });

      return {
        events: rows.map(toAuditEventSummary),
        total,
        page,
        limit,
      };
    },

    async exportCsv(query = {}) {
      const since = rangeCutoff(query.range, now());
      const rows = await deps.repository.listForExport({
        category: query.category,
        since,
      });
      return serializeAuditEventsCsv(rows.map(toAuditEventSummary));
    },
  };
}
