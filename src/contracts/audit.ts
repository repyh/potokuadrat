/**
 * Privacy, share-access, and user-management audit log shapes shared by the
 * server and the UI.
 */

export const AUDIT_CATEGORIES = ["privacy", "share_access", "users"] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_RANGES = ["7d", "30d", "90d", "all"] as const;
export type AuditRange = (typeof AUDIT_RANGES)[number];

export interface AuditEventSummary {
  id: string;
  /** ISO 8601. */
  createdAt: string;
  /** Null for system-initiated actions or if the acting user was removed. */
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
}

export interface AuditLogQuery {
  category?: AuditCategory;
  range?: AuditRange;
  /** 1-based page number. */
  page?: number;
  limit?: number;
}

export interface AuditLogPage {
  events: AuditEventSummary[];
  /** Events matching the requested filters, not the page size. */
  total: number;
  page: number;
  limit: number;
}
