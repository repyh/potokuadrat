/**
 * Share and gallery shapes shared by the server and the UI. The string unions mirror
 * the Postgres enums; `src/server/db/schema/enums.test.ts` keeps them in sync.
 */

import type { BrandingOverride, ResolvedBranding } from "./branding";

export const SHARE_MODES = ["public", "password", "magic_link"] as const;
export type ShareMode = (typeof SHARE_MODES)[number];

export const DOWNLOAD_QUALITIES = ["original", "web"] as const;
export type DownloadQuality = (typeof DOWNLOAD_QUALITIES)[number];

export const DOWNLOAD_SCOPES = ["all", "favorites"] as const;
export type DownloadScope = (typeof DOWNLOAD_SCOPES)[number];

/**
 * Everything the gallery page needs to decide what to render. Access rules are
 * resolved on the server; the UI never compares expiry or policy itself.
 *
 * When `access` is `"magic_link_required"`, submitting `POST /api/share/:slug/magic/request`
 * returns `MagicLinkRequestResponse`, which transitions the gate UI locally to the
 * `magic_link_sent` confirmation state without altering server `GalleryAccess`.
 */
export const GALLERY_ACCESS = [
  "ok",
  "password_required",
  "magic_link_required",
  "expired",
  "unavailable",
] as const;
export type GalleryAccess = (typeof GALLERY_ACCESS)[number];

export interface SharePolicy {
  mode: ShareMode;
  allowDownload: boolean;
  allowedQualities: DownloadQuality[];
  stripMetadata: boolean;
  /** ISO 8601, or null when the share never expires. */
  expiresAt: string | null;
}

export interface GalleryOrientationCounts {
  landscape: number;
  portrait: number;
}

/** Minimal metadata exposed while a share is locked or unavailable. */
export interface GalleryPreview {
  title: string;
  branding: BrandingOverride | null;
  photographerName: string | null;
  footerEnabled: boolean;
}

export interface GalleryAlbum {
  slug: string;
  title: string;
  photoCount: number;
  totalBytes: number;
  orientationCounts: GalleryOrientationCounts;
  footerEnabled: boolean;
  branding: BrandingOverride | null;
  resolvedBranding?: ResolvedBranding;
  photographerName: string | null;
}

export interface GalleryState {
  access: GalleryAccess;
  album: GalleryAlbum | null;
  policy: SharePolicy | null;
  resolvedBranding?: ResolvedBranding | null;
  preview?: GalleryPreview | null;
}

/**
 * Server-side favorites for a magic-link session. Public and password shares keep
 * favorites in the browser instead, so this shape is only returned for magic links.
 */
export interface FavoritesResponse {
  photoIds: string[];
}

/** Admin view of a share recipient. The token itself is never returned again. */
export interface ShareRecipientSummary {
  id: string;
  email: string;
  /** ISO 8601; null means the token never expires. */
  expiresAt: string | null;
  /** ISO 8601 once the link has been exchanged. */
  usedAt: string | null;
  createdAt: string;
}

export interface ShareSummary {
  id: string;
  albumId: string;
  slug: string;
  mode: ShareMode;
  expiresAt: string | null;
  allowDownload: boolean;
  allowedQualities: DownloadQuality[];
  /** null inherits the organization policy. */
  stripMetadata: boolean | null;
  /** Size of the frozen subset; null when the share follows the whole album. */
  photoCount: number | null;
  recipientCount: number;
  /** Page views recorded for this link. */
  visits: number;
  /** Distinct visitors recorded for this link. */
  uniqueVisitors: number;
  /** Photos favorited across sessions on this link. */
  favoritesCount: number;
  /** Lightbox / individual photo views recorded for this link. */
  photoViews: number;
  /** Original-quality downloads recorded for this link. */
  downloadsOriginal: number;
  /** Web-quality downloads recorded for this link. */
  downloadsWeb: number;
  /** ISO 8601 of the most recent view; null when the link was never opened. */
  lastVisitAt: string | null;
  /** ISO 8601 when the share was revoked early; null while active. */
  revokedAt: string | null;
  createdAt: string;
}

export const SHARE_INDEX_SORTS = ["newest", "expiring"] as const;
export type ShareIndexSort = (typeof SHARE_INDEX_SORTS)[number];

/** A share in the cross-album organizer index; it carries the album it belongs to. */
export interface ShareIndexRow extends ShareSummary {
  albumTitle: string;
  albumSlug: string;
}

export interface ShareIndexQuery {
  mode?: ShareMode;
  /** true returns only expired links, false only live ones; omit for all. */
  expired?: boolean;
  /** Matches the album title or slug. */
  search?: string;
  sort?: ShareIndexSort;
  /** 1-based page number. */
  page?: number;
  limit?: number;
}

export interface ShareIndexPage {
  shares: ShareIndexRow[];
  /** Rows matching the filters, not the page size. */
  total: number;
  page: number;
  limit: number;
}

export interface ShareDetail extends ShareSummary {
  branding: BrandingOverride | null;
  /** null keeps the whole album, so new photos appear after a re-index. */
  photoIds: string[] | null;
  recipients: ShareRecipientSummary[];
}

export interface ShareListResponse {
  shares: ShareSummary[];
}

export interface ShareDetailResponse {
  share: ShareDetail;
}

export interface CreateShareResponse {
  share: ShareDetail;
  /** One fresh link per recipient; they cannot be retrieved again. */
  links: IssuedMagicLink[];
}

export interface CreateShareInput {
  mode: ShareMode;
  expiresAt?: string | null;
  allowDownload?: boolean;
  allowedQualities?: DownloadQuality[];
  /** null inherits the organization policy. */
  stripMetadata?: boolean | null;
  branding?: BrandingOverride | null;
  /** Required when `mode` is `password`. */
  password?: string;
  photoIds?: string[] | null;
  /** Magic-link recipients; each one receives a one-time link. */
  recipients?: string[];
}

export interface UpdateShareInput {
  mode?: ShareMode;
  expiresAt?: string | null;
  allowDownload?: boolean;
  allowedQualities?: DownloadQuality[];
  stripMetadata?: boolean | null;
  branding?: BrandingOverride | null;
  /** Required when switching to `password` mode without an existing hash. */
  password?: string;
  photoIds?: string[] | null;
}

/** A freshly issued one-time link. It cannot be retrieved again. */
export interface IssuedMagicLink {
  recipientId: string;
  email: string;
  url: string;
  /** ISO 8601. */
  expiresAt: string;
  /** True when the server queued an outbound SMTP email for this link; false when manual copy is needed. */
  emailed?: boolean;
}

export const MAGIC_LINK_DELIVERIES = ["email", "manual"] as const;
export type MagicLinkDelivery = (typeof MAGIC_LINK_DELIVERIES)[number];

/** Request body for `POST /api/share/:slug/magic/request`. */
export interface MagicLinkRequestInput {
  email: string;
}

/** Response from `POST /api/share/:slug/magic/request` (C6 `magic_link_sent` step). */
export interface MagicLinkRequestResponse {
  accepted: true;
  delivery: MagicLinkDelivery;
  message: string;
}

/** Response from `POST /api/share/:slug/photos/:photoId/view`. */
export interface RecordPhotoViewResponse {
  recorded: boolean;
}

export interface DownloadRequest {
  quality: DownloadQuality;
  scope: DownloadScope;
  /** Restricts a favorites download to the given photos. */
  photoIds?: string[];
}
