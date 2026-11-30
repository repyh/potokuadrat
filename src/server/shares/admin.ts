import "server-only";

import type {
  CreateShareInput,
  DownloadQuality,
  IssuedMagicLink,
  ShareDetail,
  ShareIndexPage,
  ShareIndexQuery,
  ShareRecipientSummary,
  ShareSummary,
  UpdateShareInput,
} from "@/contracts/share";
import type { UserRole } from "@/contracts/team";

import { safeRecordAudit } from "@/server/audit/service";
import type { AuditActor, AuditWriter } from "@/server/audit/types";
import { redactMailError } from "@/server/mail/redact";

import type {
  AdminRecipientRecord,
  AdminShareDetailRecord,
  AdminShareRecord,
  ShareAdminRepository,
} from "./admin-repository";
import { createShareSlug } from "./slug";
import { createMagicToken, magicLinkUrl, magicTokenExpiry } from "./token";

export class ShareValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShareValidationError";
  }
}

export class ShareNotFoundError extends Error {
  constructor(message = "Share not found.") {
    super(message);
    this.name = "ShareNotFoundError";
  }
}

export interface MagicLinkIssuedEvent {
  shareId: string;
  slug: string;
  link: IssuedMagicLink;
}

export interface ShareAdminDeps {
  repository: ShareAdminRepository;
  hashPassword: (password: string) => Promise<string>;
  /** Absolute app URL used to build copyable magic links. */
  baseUrl: () => string;
  now?: () => Date;
  /**
   * Best-effort hook fired after issuing or reissuing a magic link (e.g. SMTP queue).
   * Return `true` when an outbound email was queued, or `false` / `void` when manual delivery is needed.
   */
  onMagicLinkIssued?: (event: MagicLinkIssuedEvent) => Promise<boolean | void>;
  /** Optional audit writer for recording privacy and share-access events. */
  audit?: AuditWriter;
}

export interface CreateShareResult {
  share: ShareDetail;
  links: IssuedMagicLink[];
}

export type ShareActor = string | { userId: string; role: UserRole; email?: string };

function ownerScopeFor(actor: ShareActor): string | null {
  if (typeof actor === "string") {
    return actor;
  }
  return actor.role === "admin" ? null : actor.userId;
}

function auditActorFor(actor: ShareActor): AuditActor {
  if (typeof actor === "string") {
    return { userId: actor, email: "" };
  }
  return { userId: actor.userId, email: actor.email ?? "" };
}

function formatStripMetadataOverride(value: boolean | null): string {
  if (value === null) {
    return "inherit";
  }
  return value ? "enabled" : "disabled";
}

function formatQualities(qualities: readonly DownloadQuality[]): string {
  return [...qualities].sort().join("+");
}

function sameQualities(
  a: readonly DownloadQuality[],
  b: readonly DownloadQuality[],
): boolean {
  return formatQualities(a) === formatQualities(b);
}

function sameInstant(a: Date | null, b: Date | null): boolean {
  if (a === null && b === null) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  return a.getTime() === b.getTime();
}

function formatExpiry(value: Date | null): string {
  return value ? value.toISOString() : "never";
}

function formatShareAccessSnapshot(row: {
  mode: string;
  allowDownload: boolean;
  allowedQualities: readonly DownloadQuality[];
  expiresAt: Date | null;
}): string {
  return [
    `mode=${row.mode}`,
    `download=${row.allowDownload ? "enabled" : "disabled"}`,
    `qualities=${formatQualities(row.allowedQualities)}`,
    `expires=${formatExpiry(row.expiresAt)}`,
  ].join(", ");
}

export interface ShareAdminService {
  list(actor: ShareActor, albumId: string): Promise<ShareSummary[]>;
  /** Cross-album index for the caller (all shares for admin, owned only for member); clamps page and limit. */
  listAll(actor: ShareActor, query?: ShareIndexQuery): Promise<ShareIndexPage>;
  detail(actor: ShareActor, shareId: string): Promise<ShareDetail | null>;
  create(actor: ShareActor, albumId: string, input: CreateShareInput): Promise<CreateShareResult>;
  update(actor: ShareActor, shareId: string, input: UpdateShareInput): Promise<ShareDetail>;
  remove(actor: ShareActor, shareId: string): Promise<boolean>;
  setPhotos(
    actor: ShareActor,
    shareId: string,
    photoIds: string[] | null,
  ): Promise<ShareDetail>;
  addRecipient(actor: ShareActor, shareId: string, email: string): Promise<IssuedMagicLink>;
  removeRecipient(
    actor: ShareActor,
    shareId: string,
    recipientId: string,
  ): Promise<boolean>;
  reissueMagicLink(
    actor: ShareActor,
    shareId: string,
    recipientId: string,
  ): Promise<IssuedMagicLink>;
}

function toRecipient(row: AdminRecipientRecord): ShareRecipientSummary {
  return {
    id: row.id,
    email: row.email,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    usedAt: row.usedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toSummary(row: AdminShareRecord): ShareSummary {
  return {
    id: row.id,
    albumId: row.albumId,
    slug: row.slug,
    mode: row.mode,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    allowDownload: row.allowDownload,
    allowedQualities: row.allowedQualities,
    stripMetadata: row.stripMetadata,
    photoCount: row.photoCount > 0 ? row.photoCount : null,
    recipientCount: row.recipientCount,
    visits: row.visits,
    uniqueVisitors: row.uniqueVisitors,
    favoritesCount: row.favoritesCount,
    photoViews: row.photoViews,
    downloadsOriginal: row.downloadsOriginal,
    downloadsWeb: row.downloadsWeb,
    lastVisitAt: toIsoOrNull(row.lastVisitAt),
    revokedAt: toIsoOrNull(row.revokedAt),
    createdAt: row.createdAt.toISOString(),
  };
}

function toDetail(row: AdminShareDetailRecord): ShareDetail {
  return {
    ...toSummary(row),
    branding: row.branding,
    photoIds: row.photoIds,
    recipients: row.recipients.map(toRecipient),
  };
}

function parseExpiry(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createShareAdminService(deps: ShareAdminDeps): ShareAdminService {
  function now(): Date {
    return deps.now?.() ?? new Date();
  }

  async function validatePhotoIds(
    albumId: string,
    photoIds: string[] | null | undefined,
  ): Promise<string[] | null> {
    if (photoIds === null || photoIds === undefined || photoIds.length === 0) {
      return null;
    }

    const unique = [...new Set(photoIds)];
    const valid = await deps.repository.photoIdsInAlbum(albumId, unique);
    if (valid.length !== unique.length) {
      throw new ShareValidationError("Some photos do not belong to this album.");
    }
    return unique;
  }

  async function notifyMagicLinkIssued(
    shareId: string,
    slug: string,
    link: IssuedMagicLink,
  ): Promise<boolean> {
    if (!deps.onMagicLinkIssued) {
      return false;
    }

    try {
      const queued = await deps.onMagicLinkIssued({ shareId, slug, link });
      return queued === true;
    } catch (error) {
      console.error(
        `[shares] failed to deliver magic-link notification for share ${shareId}: ${redactMailError(error)}`,
      );
      return false;
    }
  }

  async function issueLink(
    shareId: string,
    slug: string,
    email: string,
  ): Promise<IssuedMagicLink> {
    const { token, tokenHash } = createMagicToken();
    const expiresAt = magicTokenExpiry(now());
    const recipient = await deps.repository.upsertRecipient(
      shareId,
      email.toLowerCase(),
      tokenHash,
      expiresAt,
    );

    const link: IssuedMagicLink = {
      recipientId: recipient.id,
      email: recipient.email,
      url: magicLinkUrl(deps.baseUrl(), slug, token),
      expiresAt: expiresAt.toISOString(),
    };
    const emailed = await notifyMagicLinkIssued(shareId, slug, link);
    return { ...link, emailed };
  }

  async function updateShare(
    actor: ShareActor,
    shareId: string,
    input: UpdateShareInput,
  ): Promise<ShareDetail> {
    const scope = ownerScopeFor(actor);
    const owned = await deps.repository.findOwnedShare(shareId, scope);
    if (!owned) {
      throw new ShareNotFoundError();
    }
    if (owned.revokedAt) {
      throw new ShareValidationError("Revoked shares cannot be modified.");
    }

    const nextMode = input.mode ?? owned.mode;
    if (nextMode === "password" && !owned.hasPassword && !input.password) {
      throw new ShareValidationError("A password share needs a password.");
    }

    const photoIds =
      input.photoIds === undefined
        ? undefined
        : await validatePhotoIds(owned.albumId, input.photoIds);

    const passwordHash = input.password ? await deps.hashPassword(input.password) : undefined;

    await deps.repository.updateShare(shareId, {
      mode: input.mode,
      passwordHash,
      expiresAt: input.expiresAt === undefined ? undefined : parseExpiry(input.expiresAt),
      allowDownload: input.allowDownload,
      allowedQualities: input.allowedQualities,
      stripMetadata: input.stripMetadata,
      branding: input.branding,
      photoIds,
    });

    const detail = await deps.repository.findDetail(shareId, scope);
    if (!detail) {
      throw new ShareNotFoundError();
    }

    const auditActor = auditActorFor(actor);

    if (input.stripMetadata !== undefined) {
      const beforeStrip = owned.stripMetadata ?? null;
      if (beforeStrip !== detail.stripMetadata) {
        await safeRecordAudit(deps.audit, {
          actor: auditActor,
          category: "privacy",
          action: "share.strip_metadata.updated",
          targetType: "share",
          targetId: detail.id,
          targetLabel: detail.slug,
          scope: "share",
          beforeValue: formatStripMetadataOverride(beforeStrip),
          afterValue: formatStripMetadataOverride(detail.stripMetadata),
          affectedCount: 1,
          metadata: {
            albumId: detail.albumId,
            shareSlug: detail.slug,
            beforeStripMetadata: beforeStrip,
            afterStripMetadata: detail.stripMetadata,
          },
        });
      }
    }

    const changedFields: string[] = [];
    const beforeParts: string[] = [];
    const afterParts: string[] = [];
    const beforeMeta: Record<string, unknown> = {};
    const afterMeta: Record<string, unknown> = {};

    if (input.mode !== undefined && owned.mode !== detail.mode) {
      changedFields.push("mode");
      beforeParts.push(`mode=${owned.mode}`);
      afterParts.push(`mode=${detail.mode}`);
      beforeMeta.mode = owned.mode;
      afterMeta.mode = detail.mode;
    }

    if (
      input.allowDownload !== undefined &&
      (owned.allowDownload === undefined || owned.allowDownload !== detail.allowDownload)
    ) {
      changedFields.push("allowDownload");
      if (owned.allowDownload !== undefined) {
        beforeParts.push(`download=${owned.allowDownload ? "enabled" : "disabled"}`);
        beforeMeta.allowDownload = owned.allowDownload;
      }
      afterParts.push(`download=${detail.allowDownload ? "enabled" : "disabled"}`);
      afterMeta.allowDownload = detail.allowDownload;
    }

    if (
      input.allowedQualities !== undefined &&
      (owned.allowedQualities === undefined ||
        !sameQualities(owned.allowedQualities, detail.allowedQualities))
    ) {
      changedFields.push("allowedQualities");
      if (owned.allowedQualities !== undefined) {
        beforeParts.push(`qualities=${formatQualities(owned.allowedQualities)}`);
        beforeMeta.allowedQualities = owned.allowedQualities;
      }
      afterParts.push(`qualities=${formatQualities(detail.allowedQualities)}`);
      afterMeta.allowedQualities = detail.allowedQualities;
    }

    if (
      input.expiresAt !== undefined &&
      (owned.expiresAt === undefined || !sameInstant(owned.expiresAt, detail.expiresAt))
    ) {
      changedFields.push("expiresAt");
      if (owned.expiresAt !== undefined) {
        beforeParts.push(`expires=${formatExpiry(owned.expiresAt)}`);
        beforeMeta.expiresAt = owned.expiresAt?.toISOString() ?? null;
      }
      afterParts.push(`expires=${formatExpiry(detail.expiresAt)}`);
      afterMeta.expiresAt = detail.expiresAt?.toISOString() ?? null;
    }

    if (input.password) {
      changedFields.push("password");
      beforeParts.push(`password=${owned.hasPassword ? "set" : "none"}`);
      afterParts.push("password=updated");
      beforeMeta.hasPassword = owned.hasPassword;
      afterMeta.hasPassword = true;
    }

    if (changedFields.length > 0) {
      await safeRecordAudit(deps.audit, {
        actor: auditActor,
        category: "share_access",
        action: "share.access.updated",
        targetType: "share",
        targetId: detail.id,
        targetLabel: detail.slug,
        scope: "share",
        beforeValue: beforeParts.length > 0 ? beforeParts.join(", ") : null,
        afterValue: afterParts.join(", "),
        affectedCount: 1,
        metadata: {
          albumId: detail.albumId,
          shareSlug: detail.slug,
          changedFields,
          before: beforeMeta,
          after: afterMeta,
        },
      });
    }

    return toDetail(detail);
  }

  return {
    async list(actor, albumId) {
      const scope = ownerScopeFor(actor);
      const owned = await deps.repository.albumOwnedBy(albumId, scope);
      if (!owned) {
        throw new ShareNotFoundError("Album not found.");
      }

      const rows = await deps.repository.listByAlbum(albumId, scope);
      return rows.map(toSummary);
    },

    async listAll(actor, query = {}) {
      const scope = ownerScopeFor(actor);
      const page = Math.max(1, Math.trunc(query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Math.trunc(query.limit ?? 20)));
      const sort = query.sort === "expiring" ? "expiring" : "newest";

      const { rows, total } = await deps.repository.listAll(scope, {
        mode: query.mode,
        expired: query.expired,
        search: query.search,
        sort,
        offset: (page - 1) * limit,
        limit,
      });

      return {
        shares: rows.map((row) => ({
          ...toSummary(row),
          albumTitle: row.albumTitle,
          albumSlug: row.albumSlug,
        })),
        total,
        page,
        limit,
      };
    },

    async detail(actor, shareId) {
      const row = await deps.repository.findDetail(shareId, ownerScopeFor(actor));
      return row ? toDetail(row) : null;
    },

    async create(actor, albumId, input) {
      const scope = ownerScopeFor(actor);
      const owned = await deps.repository.albumOwnedBy(albumId, scope);
      if (!owned) {
        throw new ShareNotFoundError("Album not found.");
      }

      if (input.mode === "password" && !input.password) {
        throw new ShareValidationError("A password share needs a password.");
      }

      const photoIds = await validatePhotoIds(albumId, input.photoIds);
      const passwordHash = input.password ? await deps.hashPassword(input.password) : null;

      const shareId = await deps.repository.createShare({
        albumId,
        slug: createShareSlug(),
        mode: input.mode,
        passwordHash,
        expiresAt: parseExpiry(input.expiresAt),
        allowDownload: input.allowDownload ?? true,
        allowedQualities: input.allowedQualities ?? ["original", "web"],
        stripMetadata: input.stripMetadata ?? null,
        branding: input.branding ?? null,
        photoIds,
      });

      try {
        const detail = await deps.repository.findDetail(shareId, scope);
        if (!detail) {
          throw new ShareNotFoundError();
        }

        const links: IssuedMagicLink[] = [];
        if (input.mode === "magic_link" && input.recipients?.length) {
          const emails = [...new Set(input.recipients.map((email) => email.toLowerCase()))];
          for (const email of emails) {
            links.push(await issueLink(shareId, detail.slug, email));
          }
        }

        const auditActor = auditActorFor(actor);
        await safeRecordAudit(deps.audit, {
          actor: auditActor,
          category: "share_access",
          action: "share.created",
          targetType: "share",
          targetId: detail.id,
          targetLabel: detail.slug,
          scope: "share",
          beforeValue: null,
          afterValue: formatShareAccessSnapshot(detail),
          affectedCount: 1,
          metadata: {
            albumId: detail.albumId,
            shareSlug: detail.slug,
            mode: detail.mode,
            allowDownload: detail.allowDownload,
            allowedQualities: detail.allowedQualities,
            expiresAt: detail.expiresAt?.toISOString() ?? null,
            stripMetadata: detail.stripMetadata,
            recipientCount: links.length,
          },
        });

        if (detail.stripMetadata !== null) {
          await safeRecordAudit(deps.audit, {
            actor: auditActor,
            category: "privacy",
            action: "share.strip_metadata.updated",
            targetType: "share",
            targetId: detail.id,
            targetLabel: detail.slug,
            scope: "share",
            beforeValue: "inherit",
            afterValue: formatStripMetadataOverride(detail.stripMetadata),
            affectedCount: 1,
            metadata: {
              albumId: detail.albumId,
              shareSlug: detail.slug,
              beforeStripMetadata: null,
              afterStripMetadata: detail.stripMetadata,
            },
          });
        }

        return { share: toDetail(detail), links };
      } catch (error) {
        // Do not leave a half-created share behind when recipient issuance fails.
        await deps.repository.deleteShare(shareId).catch(() => {});
        throw error;
      }
    },

    async remove(actor, shareId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerScopeFor(actor));
      if (!owned) {
        return false;
      }

      if (!owned.revokedAt) {
        await deps.repository.revokeShare(shareId, now());
        await safeRecordAudit(deps.audit, {
          actor: auditActorFor(actor),
          category: "share_access",
          action: "share.revoked",
          targetType: "share",
          targetId: shareId,
          targetLabel: owned.slug,
          scope: "share",
          beforeValue: "active",
          afterValue: "revoked",
          affectedCount: 1,
          metadata: {
            albumId: owned.albumId,
            shareSlug: owned.slug,
            mode: owned.mode,
          },
        });
      }
      return true;
    },

    update: updateShare,

    async setPhotos(actor, shareId, photoIds) {
      return updateShare(actor, shareId, { photoIds });
    },

    async addRecipient(actor, shareId, email) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerScopeFor(actor));
      if (!owned) {
        throw new ShareNotFoundError();
      }
      if (owned.revokedAt) {
        throw new ShareValidationError("Revoked shares cannot be modified.");
      }
      if (owned.mode !== "magic_link") {
        throw new ShareValidationError("Magic links are only available for magic-link shares.");
      }

      return issueLink(shareId, owned.slug, email);
    },

    async removeRecipient(actor, shareId, recipientId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerScopeFor(actor));
      if (!owned) {
        return false;
      }

      await deps.repository.removeRecipient(shareId, recipientId);
      return true;
    },

    async reissueMagicLink(actor, shareId, recipientId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerScopeFor(actor));
      if (!owned) {
        throw new ShareNotFoundError();
      }
      if (owned.revokedAt) {
        throw new ShareValidationError("Revoked shares cannot be modified.");
      }
      if (owned.mode !== "magic_link") {
        throw new ShareValidationError("Magic links are only available for magic-link shares.");
      }

      const { token, tokenHash } = createMagicToken();
      const expiresAt = magicTokenExpiry(now());
      const recipient = await deps.repository.replaceRecipientToken(
        shareId,
        recipientId,
        tokenHash,
        expiresAt,
      );
      if (!recipient) {
        throw new ShareNotFoundError("Recipient not found.");
      }

      const link: IssuedMagicLink = {
        recipientId: recipient.id,
        email: recipient.email,
        url: magicLinkUrl(deps.baseUrl(), owned.slug, token),
        expiresAt: expiresAt.toISOString(),
      };
      const emailed = await notifyMagicLinkIssued(shareId, owned.slug, link);
      return { ...link, emailed };
    },
  };
}
