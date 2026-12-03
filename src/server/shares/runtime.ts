import "server-only";

import { hashPassword } from "better-auth/crypto";

import { getAuditRepository } from "@/server/audit/runtime";
import { getDb } from "@/server/db/client";
import { enqueueSendMagicLink } from "@/server/jobs";
import { getAppBaseUrl, isSmtpConfigured } from "@/server/mail/config";

import { resolveEffectiveBranding } from "./branding";
import type { ShareAdminRepository } from "./admin-repository";
import { createDrizzleShareAdminRepository } from "./admin-repository";
import type { ShareAdminService } from "./admin";
import { createShareAdminService } from "./admin";
import type { ShareRepository } from "./repository";
import { createDrizzleShareRepository } from "./repository";

let repository: ShareRepository | null = null;
let adminRepository: ShareAdminRepository | null = null;
let adminService: ShareAdminService | null = null;

export function getShareRepository(): ShareRepository {
  repository ??= createDrizzleShareRepository(getDb());
  return repository;
}

export function getShareAdminService(): ShareAdminService {
  adminRepository ??= createDrizzleShareAdminRepository(getDb());
  adminService ??= createShareAdminService({
    repository: adminRepository,
    hashPassword: (password) => hashPassword(password),
    baseUrl: () => getAppBaseUrl(),
    audit: getAuditRepository(),
    onMagicLinkIssued: async ({ shareId, slug, link }) => {
      if (!isSmtpConfigured()) {
        return false;
      }

      const share = await getShareRepository().findBySlug(slug).catch(() => null);
      const accent = share
        ? resolveEffectiveBranding({
            share: share.shareBranding,
            album: share.albumBranding,
            organization: { accent: share.organizationAccent ?? null },
          }).accent
        : null;
      await enqueueSendMagicLink({
        to: link.email,
        url: link.url,
        albumTitle: share?.albumTitle ?? null,
        photographerName: share?.photographerName ?? null,
        expiresAt: link.expiresAt,
        accent,
        shareId,
        recipientId: link.recipientId,
      });
      return true;
    },
  });
  return adminService;
}
