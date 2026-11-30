import type {
  AuditCategory,
  AuditEventSummary,
  AuditLogQuery,
  AuditRange,
} from "@/contracts/audit";

import { formatCount } from "./format";
import { formatRetentionMonths } from "./share-analytics";

export const AUDIT_PAGE_SIZE = 25;
export const MAX_AUDIT_PAGE_SIZE = 100;

export type AuditCategoryFilter = AuditCategory | "all";

export const AUDIT_SETTINGS_SUBNAV_ITEMS = [
  { id: "branding", label: "Branding & Delivery", href: "/admin/settings" },
  { id: "users", label: "Users", href: "/admin/settings/users" },
  { id: "audit", label: "Audit log", href: "/admin/settings/audit" },
] as const;

export const AUDIT_CATEGORY_FILTERS: readonly {
  value: AuditCategoryFilter;
  label: string;
}[] = [
  { value: "all", label: "All" },
  { value: "privacy", label: "Privacy" },
  { value: "share_access", label: "Share access" },
  { value: "users", label: "Users" },
];

export const AUDIT_RANGE_OPTIONS: readonly {
  value: AuditRange;
  label: string;
}[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
];

export interface AuditQueryUrlParams {
  category: AuditCategoryFilter;
  range: AuditRange;
  page?: number;
  limit?: number;
}

export interface AuditPaginationBounds {
  clampedPage: number;
  totalPages: number;
  start: number;
  end: number;
  hasPrev: boolean;
  hasNext: boolean;
}

const TABLE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const FULL_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function clampPositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const int = Math.max(1, Math.trunc(value));
  return max !== undefined ? Math.min(max, int) : int;
}

/**
 * Builds the `/api/admin/audit` URL for the active filter, range, and page.
 */
export function buildAuditApiUrl(params: AuditQueryUrlParams): string {
  const search = new URLSearchParams();
  if (params.category !== "all") {
    search.set("category", params.category);
  }
  search.set("range", params.range);
  search.set("page", String(clampPositiveInt(params.page, 1)));
  search.set(
    "limit",
    String(clampPositiveInt(params.limit, AUDIT_PAGE_SIZE, MAX_AUDIT_PAGE_SIZE)),
  );
  return `/api/admin/audit?${search.toString()}`;
}

/**
 * Builds the `/api/admin/audit/export` download URL preserving active filters.
 */
export function buildAuditExportUrl(
  params: Pick<AuditQueryUrlParams, "category" | "range">,
): string {
  const search = new URLSearchParams();
  if (params.category !== "all") {
    search.set("category", params.category);
  }
  search.set("range", params.range);
  const query = search.toString();
  return query ? `/api/admin/audit/export?${query}` : "/api/admin/audit/export";
}

/**
 * Converts UI filter state to a server-compatible `AuditLogQuery`.
 */
export function toAuditLogQuery(params: AuditQueryUrlParams): AuditLogQuery {
  return {
    category: params.category === "all" ? undefined : params.category,
    range: params.range,
    page: clampPositiveInt(params.page, 1),
    limit: clampPositiveInt(params.limit, AUDIT_PAGE_SIZE, MAX_AUDIT_PAGE_SIZE),
  };
}

export function formatAuditCategory(category: AuditCategory): string {
  switch (category) {
    case "privacy":
      return "Privacy";
    case "share_access":
      return "Share access";
    case "users":
      return "Users";
  }
}

export function formatAuditActor(actorEmail: string): string {
  const trimmed = actorEmail.trim();
  if (!trimmed || trimmed.toLowerCase() === "system") {
    return "System";
  }
  return trimmed;
}

export function formatAuditAction(
  event: Pick<AuditEventSummary, "action" | "beforeValue" | "afterValue">,
): string {
  switch (event.action) {
    case "organization.strip_metadata.updated":
      if (event.afterValue === "disabled") {
        return "Disabled EXIF stripping";
      }
      if (event.afterValue === "enabled") {
        return "Enabled EXIF stripping";
      }
      return "Updated EXIF stripping";
    case "share.strip_metadata.updated":
      if (event.afterValue === "disabled") {
        return "Disabled share EXIF stripping";
      }
      if (event.afterValue === "enabled") {
        return "Enabled share EXIF stripping";
      }
      if (event.afterValue === "inherit") {
        return "Reset share EXIF stripping";
      }
      return "Updated share EXIF stripping";
    case "share.created":
      return "Created share";
    case "share.access.updated":
      return "Updated share access";
    case "share.revoked":
      return "Revoked share";
    case "user.invited":
      return "Invited user";
    case "user.invitation.resent":
      return "Resent invitation";
    case "user.invitation.cancelled":
      return "Cancelled invitation";
    case "user.invitation.accepted":
      return "Accepted invitation";
    case "user.role.updated":
      return "Changed user role";
    case "user.password.reset":
      return "Reset user password";
    case "user.disabled":
      return "Disabled user";
    default: {
      const normalized = event.action.replace(/[._]+/g, " ").trim();
      if (!normalized) {
        return "Recorded event";
      }
      return normalized.charAt(0).toUpperCase() + normalized.slice(1);
    }
  }
}

export function formatAuditTarget(
  event: Pick<AuditEventSummary, "targetType" | "targetLabel">,
): string {
  const label = event.targetLabel.trim();
  if (!label) {
    return event.targetType.trim() || "—";
  }
  if (event.targetType === "share") {
    return label.startsWith("/s/") ? label : `/s/${label}`;
  }
  return label;
}

export function formatAuditScope(
  event: Pick<AuditEventSummary, "scope" | "targetType">,
): string {
  const raw = (event.scope ?? event.targetType).trim().toLowerCase();
  switch (raw) {
    case "organization":
      return "Organization default";
    case "share":
      return "Single share";
    case "team":
      return "Team & invitations";
    case "user":
      return "User account";
    case "invitation":
      return "Team invitation";
    case "":
      return "—";
    default:
      return raw.charAt(0).toUpperCase() + raw.slice(1).replace(/[_-]+/g, " ");
  }
}

export function formatAuditTimeTable(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return `${TABLE_TIME_FORMATTER.format(date)} UTC`;
}

export function formatAuditTimeFull(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso || "—";
  }
  return `${FULL_TIME_FORMATTER.format(date)} UTC`;
}

export function formatAuditValue(
  value: string | null,
  action?: string,
): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const isMetadataAction =
    action === "organization.strip_metadata.updated" ||
    action === "share.strip_metadata.updated";

  if (isMetadataAction) {
    if (trimmed === "enabled") {
      return "Strip ON";
    }
    if (trimmed === "disabled") {
      return "Strip OFF";
    }
    if (trimmed === "inherit") {
      return "Inherit org";
    }
  }

  switch (trimmed) {
    case "admin":
      return "Admin";
    case "member":
      return "Member";
    case "active":
      return "Active";
    case "revoked":
      return "Revoked";
    case "disabled":
      return "Disabled";
    case "enabled":
      return "Enabled";
    case "cancelled":
      return "Cancelled";
    case "invited":
      return "Invited";
    case "password_reset":
      return "Password reset";
    default:
      break;
  }

  if (ISO_TIMESTAMP_PATTERN.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatAuditTimeTable(trimmed);
    }
  }

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Returns true when an audit change weakens privacy (disables EXIF stripping)
 * so the inspector can render the `After` pill with warning emphasis.
 */
export function isPrivacyExposureChange(
  event: Pick<AuditEventSummary, "action" | "afterValue">,
): boolean {
  return (
    (event.action === "organization.strip_metadata.updated" ||
      event.action === "share.strip_metadata.updated") &&
    event.afterValue === "disabled"
  );
}

export function formatAuditAffectedCount(
  event: Pick<AuditEventSummary, "affectedCount" | "targetType" | "scope">,
): string | null {
  if (event.affectedCount === null || event.affectedCount === undefined) {
    return null;
  }
  const count = Math.max(0, Math.trunc(event.affectedCount));
  const formatted = formatCount(count);

  if (event.scope === "organization" || event.targetType === "organization") {
    return count === 1 ? "1 share affected" : `${formatted} shares affected`;
  }
  if (event.targetType === "share" || event.scope === "share") {
    return count === 1 ? "1 share affected" : `${formatted} shares affected`;
  }
  if (event.targetType === "invitation") {
    return count === 1 ? "1 invitation affected" : `${formatted} invitations affected`;
  }
  if (event.targetType === "user" || event.scope === "user") {
    return count === 1 ? "1 account affected" : `${formatted} accounts affected`;
  }

  return count === 1 ? "1 record affected" : `${formatted} records affected`;
}

export function formatAuditRetentionCopy(retentionMonths: number): string {
  const windowLabel = formatRetentionMonths(retentionMonths);
  return `Privacy, share access, and user changes across the studio. Retained for ${windowLabel}.`;
}

export function formatAuditCountLabel(total: number): string {
  const safe = Math.max(0, Math.trunc(total));
  return `${formatCount(safe)} ${safe === 1 ? "event" : "events"}`;
}

export function getAuditPagination(
  page: number,
  limit: number,
  total: number,
): AuditPaginationBounds {
  const safeLimit = clampPositiveInt(limit, AUDIT_PAGE_SIZE, MAX_AUDIT_PAGE_SIZE);
  const safeTotal = Math.max(0, Math.trunc(total));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const clampedPage = Math.min(totalPages, clampPositiveInt(page, 1));

  if (safeTotal === 0) {
    return {
      clampedPage: 1,
      totalPages: 1,
      start: 0,
      end: 0,
      hasPrev: false,
      hasNext: false,
    };
  }

  const start = (clampedPage - 1) * safeLimit + 1;
  const end = Math.min(clampedPage * safeLimit, safeTotal);

  return {
    clampedPage,
    totalPages,
    start,
    end,
    hasPrev: clampedPage > 1,
    hasNext: clampedPage < totalPages,
  };
}

/**
 * Serializes an audit entry into readable plain text for the "Copy entry" button.
 */
export function serializeAuditEntryForCopy(event: AuditEventSummary): string {
  const lines = [
    `Audit entry: ${event.id}`,
    `Time: ${formatAuditTimeFull(event.createdAt)} (${event.createdAt})`,
    `Category: ${formatAuditCategory(event.category)}`,
    `Action: ${formatAuditAction(event)} (${event.action})`,
    `Actor: ${formatAuditActor(event.actorEmail)}`,
    `Target: ${formatAuditTarget(event)} (${event.targetType})`,
    `Scope: ${formatAuditScope(event)}`,
  ];

  const beforeLabel = formatAuditValue(event.beforeValue, event.action);
  if (beforeLabel !== null) {
    lines.push(`Before: ${beforeLabel}`);
  }

  const afterLabel = formatAuditValue(event.afterValue, event.action);
  if (afterLabel !== null) {
    lines.push(`After: ${afterLabel}`);
  }

  const affected = formatAuditAffectedCount(event);
  if (affected !== null) {
    lines.push(`Affected: ${affected}`);
  }

  return lines.join("\n");
}
