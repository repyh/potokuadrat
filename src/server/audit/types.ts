import type { AuditCategory } from "@/contracts/audit";

export interface AuditActor {
  userId: string | null;
  email: string;
}

export const SYSTEM_AUDIT_ACTOR: AuditActor = {
  userId: null,
  email: "system",
};

export interface RecordAuditEventInput {
  actor?: AuditActor | null;
  category: AuditCategory;
  action: string;
  targetType: string;
  targetId?: string | null;
  targetLabel: string;
  scope?: string | null;
  beforeValue?: string | null;
  afterValue?: string | null;
  affectedCount?: number | null;
  metadata?: Record<string, unknown> | null;
  createdAt?: Date;
}

export interface AuditEventRecord {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  category: AuditCategory;
  action: string;
  targetType: string;
  targetId: string | null;
  targetLabel: string;
  scope: string | null;
  beforeValue: string | null;
  afterValue: string | null;
  affectedCount: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export interface AuditWriter {
  record(input: RecordAuditEventInput): Promise<unknown>;
}

export interface AuditCleanupRepository {
  pruneOlderThan(cutoff: Date): Promise<number>;
}
