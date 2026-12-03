import "server-only";

import { hashPassword } from "better-auth/crypto";

import { getAuditRepository } from "@/server/audit/runtime";
import { getDb } from "@/server/db/client";
import { enqueueSendInvite } from "@/server/jobs";
import { getAppBaseUrl, isSmtpConfigured } from "@/server/mail/config";
import { getOrganizationRepository } from "@/server/organizations/runtime";
import { createRateLimiter, type RateLimiter } from "@/server/shares/rate-limit";

import { createDrizzleTeamRepository, type TeamRepository } from "./repository";
import { createTeamService, type TeamService } from "./service";

/** Three invitations or resends per email per 10 minutes. */
export const inviteEmailLimiter: RateLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 3,
});

let repository: TeamRepository | null = null;
let service: TeamService | null = null;

export function getTeamRepository(): TeamRepository {
  repository ??= createDrizzleTeamRepository(getDb());
  return repository;
}

export function getTeamService(): TeamService {
  service ??= createTeamService({
    repository: getTeamRepository(),
    hashPassword: (password) => hashPassword(password),
    baseUrl: () => getAppBaseUrl(),
    rateLimiter: inviteEmailLimiter,
    audit: getAuditRepository(),
    deliverInvite: async (event) => {
      if (!isSmtpConfigured()) {
        return false;
      }

      const org = await getOrganizationRepository().get().catch(() => null);
      await enqueueSendInvite({
        to: event.email,
        inviteUrl: event.inviteUrl,
        role: event.role,
        invitedByName: event.invitedByName,
        invitedByEmail: event.invitedByEmail,
        organizationName: org?.title?.trim() || org?.name?.trim() || null,
        accent: org?.accent ?? null,
        expiresAt: event.expiresAt,
        invitationId: event.invitationId,
      });
      return true;
    },
  });
  return service;
}
