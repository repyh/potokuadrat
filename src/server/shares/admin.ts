import "server-only";

import type {
  CreateShareInput,
  IssuedMagicLink,
  ShareDetail,
  ShareIndexPage,
  ShareIndexQuery,
  ShareRecipientSummary,
  ShareSummary,
  UpdateShareInput,
} from "@/contracts/share";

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
  /** Best-effort hook fired after issuing or reissuing a magic link (e.g. SMTP queue). */
  onMagicLinkIssued?: (event: MagicLinkIssuedEvent) => Promise<void>;
}

export interface CreateShareResult {
  share: ShareDetail;
  links: IssuedMagicLink[];
}

export interface ShareAdminService {
  list(ownerUserId: string, albumId: string): Promise<ShareSummary[]>;
  /** Cross-album index for the organizer; clamps page and limit. */
  listAll(ownerUserId: string, query?: ShareIndexQuery): Promise<ShareIndexPage>;
  detail(ownerUserId: string, shareId: string): Promise<ShareDetail | null>;
  create(ownerUserId: string, albumId: string, input: CreateShareInput): Promise<CreateShareResult>;
  update(ownerUserId: string, shareId: string, input: UpdateShareInput): Promise<ShareDetail>;
  remove(ownerUserId: string, shareId: string): Promise<boolean>;
  setPhotos(
    ownerUserId: string,
    shareId: string,
    photoIds: string[] | null,
  ): Promise<ShareDetail>;
  addRecipient(ownerUserId: string, shareId: string, email: string): Promise<IssuedMagicLink>;
  removeRecipient(
    ownerUserId: string,
    shareId: string,
    recipientId: string,
  ): Promise<boolean>;
  reissueMagicLink(
    ownerUserId: string,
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
    uniqueVisitors: row.uniqueVisitors ?? 0,
    favoritesCount: row.favoritesCount ?? 0,
    photoViews: row.photoViews ?? 0,
    downloadsOriginal: row.downloadsOriginal ?? 0,
    downloadsWeb: row.downloadsWeb ?? 0,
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
  ): Promise<void> {
    if (!deps.onMagicLinkIssued) {
      return;
    }

    try {
      await deps.onMagicLinkIssued({ shareId, slug, link });
    } catch (error) {
      console.error(
        `[shares] failed to deliver magic-link notification for share ${shareId}: ${redactMailError(error)}`,
      );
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
    await notifyMagicLinkIssued(shareId, slug, link);
    return link;
  }

  async function updateShare(
    ownerUserId: string,
    shareId: string,
    input: UpdateShareInput,
  ): Promise<ShareDetail> {
    const owned = await deps.repository.findOwnedShare(shareId, ownerUserId);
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

    const detail = await deps.repository.findDetail(shareId, ownerUserId);
    if (!detail) {
      throw new ShareNotFoundError();
    }
    return toDetail(detail);
  }

  return {
    async list(ownerUserId, albumId) {
      const owned = await deps.repository.albumOwnedBy(albumId, ownerUserId);
      if (!owned) {
        throw new ShareNotFoundError("Album not found.");
      }

      const rows = await deps.repository.listByAlbum(albumId, ownerUserId);
      return rows.map(toSummary);
    },

    async listAll(ownerUserId, query = {}) {
      const page = Math.max(1, Math.trunc(query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Math.trunc(query.limit ?? 20)));
      const sort = query.sort === "expiring" ? "expiring" : "newest";

      const { rows, total } = await deps.repository.listAll(ownerUserId, {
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

    async detail(ownerUserId, shareId) {
      const row = await deps.repository.findDetail(shareId, ownerUserId);
      return row ? toDetail(row) : null;
    },

    async create(ownerUserId, albumId, input) {
      const owned = await deps.repository.albumOwnedBy(albumId, ownerUserId);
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
        const detail = await deps.repository.findDetail(shareId, ownerUserId);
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

        return { share: toDetail(detail), links };
      } catch (error) {
        // Do not leave a half-created share behind when recipient issuance fails.
        await deps.repository.deleteShare(shareId).catch(() => {});
        throw error;
      }
    },


    async remove(ownerUserId, shareId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerUserId);
      if (!owned) {
        return false;
      }

      if (!owned.revokedAt) {
        await deps.repository.revokeShare(shareId, now());
      }
      return true;
    },

    update: updateShare,

    async setPhotos(ownerUserId, shareId, photoIds) {
      return updateShare(ownerUserId, shareId, { photoIds });
    },

    async addRecipient(ownerUserId, shareId, email) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerUserId);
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

    async removeRecipient(ownerUserId, shareId, recipientId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerUserId);
      if (!owned) {
        return false;
      }

      await deps.repository.removeRecipient(shareId, recipientId);
      return true;
    },

    async reissueMagicLink(ownerUserId, shareId, recipientId) {
      const owned = await deps.repository.findOwnedShare(shareId, ownerUserId);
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
      await notifyMagicLinkIssued(shareId, owned.slug, link);
      return link;
    },
  };
}
