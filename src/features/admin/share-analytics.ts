import type { DriveStatus } from "@/contracts/admin";
import type { ShareDetail, ShareSummary } from "@/contracts/share";

import { formatCount, formatDay, formatRelative } from "./format";

export const MIN_ORGANIZER_PASSWORD_LENGTH = 12;

export type ShareLifecycleStatus = "revoked" | "expired" | "active";

export interface ShareLifecycleState {
  status: ShareLifecycleStatus;
  label: "Revoked" | "Expired" | "Active";
  pillClass: "is-failed" | "is-ready";
  isRevoked: boolean;
  isExpired: boolean;
  revokedBannerTitle: string | null;
  revokedBannerBody: string | null;
}

export interface ShareAnalyticsCard {
  id: "visits" | "favorites" | "downloads" | "photo_views";
  label: string;
  value: string;
  note: string;
  secondaryNote?: string;
}

export interface AnalyticsRetentionSummary {
  months: number;
  windowLabel: string;
  envVar: "ANALYTICS_RETENTION_MONTHS";
  privacySummary: string;
  pruningSummary: string;
}

export interface DriveSummaryView {
  tone: "success" | "danger" | "neutral";
  pillClass: "is-ready" | "is-failed" | "is-indexing";
  statusLabel: string;
  headline: string;
  detail: string;
}

/**
 * Resolves the lifecycle state of a share link for the organizer header and banner.
 * Soft-revocation takes precedence over expiration so revoked shares stay clearly marked
 * while their historical analytics remain inspectable (#102).
 */
export function deriveShareLifecycleState(
  share: Pick<ShareSummary, "revokedAt" | "expiresAt">,
  now: number,
): ShareLifecycleState {
  const isRevoked = share.revokedAt !== null;
  const isExpired = share.expiresAt ? new Date(share.expiresAt).getTime() <= now : false;

  if (isRevoked && share.revokedAt) {
    return {
      status: "revoked",
      label: "Revoked",
      pillClass: "is-failed",
      isRevoked: true,
      isExpired,
      revokedBannerTitle: "Share link revoked",
      revokedBannerBody: `Revoked on ${formatDay(share.revokedAt)} (${formatRelative(share.revokedAt, now)}). Guest access is disabled, while historical visits, favorites, photo views, and downloads remain inspectable below.`,
    };
  }

  if (isExpired) {
    return {
      status: "expired",
      label: "Expired",
      pillClass: "is-failed",
      isRevoked: false,
      isExpired: true,
      revokedBannerTitle: null,
      revokedBannerBody: null,
    };
  }

  return {
    status: "active",
    label: "Active",
    pillClass: "is-ready",
    isRevoked: false,
    isExpired: false,
    revokedBannerTitle: null,
    revokedBannerBody: null,
  };
}

/**
 * Formats the 4-card O14 analytics breakdown for `ShareDetailView`.
 */
export function buildShareAnalyticsCards(
  share: Pick<
    ShareDetail,
    | "mode"
    | "visits"
    | "uniqueVisitors"
    | "favoritesCount"
    | "photoViews"
    | "downloadsOriginal"
    | "downloadsWeb"
    | "recipientCount"
    | "lastVisitAt"
  >,
  now: number,
): ShareAnalyticsCard[] {
  const totalDownloads = share.downloadsOriginal + share.downloadsWeb;
  const uniqueVisitorNote = `${formatCount(share.uniqueVisitors)} ${
    share.uniqueVisitors === 1 ? "unique visitor" : "unique visitors"
  }`;
  const lastVisitNote = share.lastVisitAt
    ? `Last visit ${formatRelative(share.lastVisitAt, now)}`
    : "No visits yet";

  const favoritesNote =
    share.mode === "magic_link"
      ? share.favoritesCount === 0
        ? "Guest shortlist · no favorites yet"
        : "Guest shortlist across magic-link sessions"
      : "Magic-link sessions only";

  const photoViewsLabel =
    share.mode === "magic_link" ? "Photo views · Recipients" : "Photo views";
  const photoViewsNote =
    share.mode === "magic_link"
      ? `Lightbox views · ${formatCount(share.recipientCount)} ${
          share.recipientCount === 1 ? "recipient" : "recipients"
        }`
      : share.mode === "public"
        ? "Lightbox views · public link, no email recipients"
        : "Lightbox views · password link, no email recipients";

  return [
    {
      id: "visits",
      label: "Visits",
      value: formatCount(share.visits),
      note: uniqueVisitorNote,
      secondaryNote: lastVisitNote,
    },
    {
      id: "favorites",
      label: "Favorites",
      value: formatCount(share.favoritesCount),
      note: favoritesNote,
    },
    {
      id: "downloads",
      label: "Downloads",
      value: formatCount(totalDownloads),
      note: `Original: ${formatCount(share.downloadsOriginal)} · Web 2048: ${formatCount(share.downloadsWeb)}`,
    },
    {
      id: "photo_views",
      label: photoViewsLabel,
      value: formatCount(share.photoViews),
      note: photoViewsNote,
    },
  ];
}

export function formatRetentionMonths(months: number): string {
  const safeMonths = Number.isInteger(months) && months > 0 ? months : 12;
  return `${formatCount(safeMonths)} ${safeMonths === 1 ? "month" : "months"}`;
}

/**
 * Formats the read-only O8 Analytics retention panel copy from `OrganizationSettings.analyticsRetentionMonths`.
 */
export function buildAnalyticsRetentionSummary(months: number): AnalyticsRetentionSummary {
  const safeMonths = Number.isInteger(months) && months > 0 ? months : 12;
  const windowLabel = formatRetentionMonths(safeMonths);

  return {
    months: safeMonths,
    windowLabel,
    envVar: "ANALYTICS_RETENTION_MONTHS",
    privacySummary:
      "First-party event storage only. Unique visitors are hashed per day with zero third-party cookies or tracking scripts.",
    pruningSummary: `Scheduled cleanup automatically prunes view_events, download_events, and audit_events older than ${windowLabel}.`,
  };
}

export function formatDriveSummary(status: DriveStatus): DriveSummaryView {
  const folderCount = status.folderCount ?? 0;
  const folderWord = folderCount === 1 ? "folder" : "folders";

  if (status.state === "reachable") {
    return {
      tone: "success",
      pillClass: "is-ready",
      statusLabel: "Connected",
      headline: `Connected (${formatCount(folderCount)} ${folderWord} visible)`,
      detail: status.message,
    };
  }

  if (status.state === "failing") {
    return {
      tone: "danger",
      pillClass: "is-failed",
      statusLabel: "Failing",
      headline: "Connection failing",
      detail: status.message,
    };
  }

  return {
    tone: "neutral",
    pillClass: "is-indexing",
    statusLabel: "Not configured",
    headline: "Not configured",
    detail: status.message,
  };
}

export function validateOrganizerPasswordChange(
  currentPassword: string,
  newPassword: string,
): string | null {
  if (!currentPassword) {
    return "Enter your current password.";
  }
  if (newPassword.length < MIN_ORGANIZER_PASSWORD_LENGTH) {
    return `New password must be at least ${MIN_ORGANIZER_PASSWORD_LENGTH} characters.`;
  }
  return null;
}
