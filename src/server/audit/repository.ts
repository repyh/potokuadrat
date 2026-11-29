import "server-only";

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { AuditCategory } from "@/contracts/audit";
import * as schema from "@/server/db/schema";
import { auditEvents, users } from "@/server/db/schema";

import {
  SYSTEM_AUDIT_ACTOR,
  type AuditCleanupRepository,
  type AuditEventRecord,
  type AuditWriter,
  type RecordAuditEventInput,
} from "./types";

export interface AuditLogFilter {
  category?: AuditCategory;
  since?: Date;
  offset: number;
  limit: number;
}

export interface AuditLogQueryResult {
  rows: AuditEventRecord[];
  total: number;
}

export interface AuditRepository extends AuditWriter, AuditCleanupRepository {
  record(input: RecordAuditEventInput): Promise<AuditEventRecord>;
  query(filter: AuditLogFilter): Promise<AuditLogQueryResult>;
  listForExport(filter: Pick<AuditLogFilter, "category" | "since">): Promise<AuditEventRecord[]>;
  pruneOlderThan(cutoff: Date): Promise<number>;
}

type Database = NodePgDatabase<typeof schema>;

const columns = {
  id: auditEvents.id,
  actorUserId: auditEvents.actorUserId,
  actorEmail: auditEvents.actorEmail,
  category: auditEvents.category,
  action: auditEvents.action,
  targetType: auditEvents.targetType,
  targetId: auditEvents.targetId,
  targetLabel: auditEvents.targetLabel,
  scope: auditEvents.scope,
  beforeValue: auditEvents.beforeValue,
  afterValue: auditEvents.afterValue,
  affectedCount: auditEvents.affectedCount,
  metadata: auditEvents.metadata,
  createdAt: auditEvents.createdAt,
};

function buildWhere(filter: Pick<AuditLogFilter, "category" | "since">) {
  const conditions = [];
  if (filter.category) {
    conditions.push(eq(auditEvents.category, filter.category));
  }
  if (filter.since) {
    conditions.push(gte(auditEvents.createdAt, filter.since));
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

export function createDrizzleAuditRepository(db: Database): AuditRepository {
  return {
    async record(input) {
      let actorUserId = input.actor?.userId ?? null;
      let actorEmail = input.actor?.email?.trim() ?? "";

      if (actorUserId && !actorEmail) {
        const [user] = await db
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, actorUserId))
          .limit(1);
        if (user) {
          actorEmail = user.email;
        } else {
          actorUserId = null;
        }
      }

      if (!actorEmail) {
        actorEmail = SYSTEM_AUDIT_ACTOR.email;
      }

      const [row] = await db
        .insert(auditEvents)
        .values({
          actorUserId,
          actorEmail,
          category: input.category,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId ?? null,
          targetLabel: input.targetLabel,
          scope: input.scope ?? null,
          beforeValue: input.beforeValue ?? null,
          afterValue: input.afterValue ?? null,
          affectedCount: input.affectedCount ?? null,
          metadata: input.metadata ?? null,
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        })
        .returning(columns);

      return row;
    },

    async query(filter) {
      const where = buildWhere(filter);

      const rowsQuery = db.select(columns).from(auditEvents);
      const countQuery = db
        .select({ value: sql<number>`count(*)`.mapWith(Number) })
        .from(auditEvents);

      const [rows, totalRow] = await Promise.all([
        (where ? rowsQuery.where(where) : rowsQuery)
          .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
          .limit(filter.limit)
          .offset(filter.offset),
        where ? countQuery.where(where) : countQuery,
      ]);

      return { rows, total: totalRow[0]?.value ?? 0 };
    },

    async listForExport(filter) {
      const where = buildWhere(filter);
      const query = db.select(columns).from(auditEvents);

      return (where ? query.where(where) : query).orderBy(
        desc(auditEvents.createdAt),
        desc(auditEvents.id),
      );
    },

    async pruneOlderThan(cutoff) {
      const deleted = await db
        .delete(auditEvents)
        .where(lt(auditEvents.createdAt, cutoff));
      return deleted.rowCount ?? 0;
    },
  };
}
