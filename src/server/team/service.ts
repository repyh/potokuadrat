import "server-only";

import { randomBytes } from "node:crypto";

import type {
  AcceptInvitationInput,
  InviteUserInput,
  IssuedUserInvite,
  ResetUserPasswordInput,
  TeamInvitation,
  TeamMember,
  TeamOverviewResponse,
  UpdateUserRoleInput,
  UserRole,
} from "@/contracts/team";
import { safeRecordAudit } from "@/server/audit/service";
import type { AuditActor, AuditWriter } from "@/server/audit/types";
import { redactMailError } from "@/server/mail/redact";
import type { RateLimiter } from "@/server/shares/rate-limit";

import type { TeamInvitationRecord, TeamMemberRecord, TeamRepository } from "./repository";
import { buildInviteUrl, createInviteToken, hashInviteToken, inviteTokenExpiry } from "./token";

export class TeamValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamValidationError";
  }
}

export class TeamNotFoundError extends Error {
  constructor(message = "Not found.") {
    super(message);
    this.name = "TeamNotFoundError";
  }
}

export class TeamConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamConflictError";
  }
}

export class TeamRateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message = "Too many invitation attempts for this email. Try again later.") {
    super(message);
    this.name = "TeamRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type InvitationInvalidReason = "invalid" | "expired" | "used";

export class TeamInvitationError extends Error {
  readonly reason: InvitationInvalidReason;

  constructor(reason: InvitationInvalidReason, message: string) {
    super(message);
    this.name = "TeamInvitationError";
    this.reason = reason;
  }
}

export interface InviterContext {
  userId: string;
  name: string;
  email: string;
}

export interface InviteIssuedEvent {
  invitationId: string;
  email: string;
  role: UserRole;
  inviteUrl: string;
  expiresAt: string;
  invitedByName: string;
  invitedByEmail: string;
}

export interface InvitationPreview {
  email: string;
  role: UserRole;
  expiresAt: string;
}

export interface AcceptedInvitationResult {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface TeamServiceDeps {
  repository: TeamRepository;
  hashPassword: (password: string) => Promise<string>;
  baseUrl: () => string;
  rateLimiter: RateLimiter;
  now?: () => Date;
  generateId?: () => string;
  /**
   * Returns true when an invite email was enqueued/sent, false when SMTP is unavailable.
   * Throwing is caught and treated as `emailed: false` so admins still get the copyable URL.
   */
  deliverInvite?: (event: InviteIssuedEvent) => Promise<boolean>;
  /** Optional audit writer for recording team and user-management events. */
  audit?: AuditWriter;
}

export interface TeamService {
  overview(): Promise<TeamOverviewResponse>;
  inviteUser(inviter: InviterContext, input: InviteUserInput): Promise<IssuedUserInvite>;
  resendInvitation(inviter: InviterContext, invitationId: string): Promise<IssuedUserInvite>;
  cancelInvitation(invitationId: string, actor?: AuditActor): Promise<boolean>;
  previewInvitation(token: string): Promise<InvitationPreview>;
  acceptInvitation(input: AcceptInvitationInput): Promise<AcceptedInvitationResult>;
  updateRole(input: UpdateUserRoleInput, actor?: AuditActor): Promise<TeamMember>;
  resetPassword(input: ResetUserPasswordInput, actor?: AuditActor): Promise<void>;
  disableUser(userId: string, actor?: AuditActor): Promise<TeamMember>;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toTeamMember(record: TeamMemberRecord): TeamMember {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
    status: record.disabledAt === null ? "active" : "disabled",
    lastActiveAt: toIsoOrNull(record.lastActiveAt),
    createdAt: record.createdAt.toISOString(),
  };
}

function toTeamInvitation(record: TeamInvitationRecord): TeamInvitation {
  return {
    id: record.id,
    email: record.email,
    role: record.role,
    invitedByEmail: record.invitedByEmail,
    expiresAt: record.expiresAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
  };
}

function defaultGenerateId(): string {
  return randomBytes(16).toString("hex");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function createTeamService(deps: TeamServiceDeps): TeamService {
  function now(): Date {
    return deps.now?.() ?? new Date();
  }

  function generateId(): string {
    return (deps.generateId ?? defaultGenerateId)();
  }

  function enforceInviteRateLimit(email: string): void {
    const result = deps.rateLimiter.consume(normalizeEmail(email), now().getTime());
    if (!result.ok) {
      throw new TeamRateLimitError(result.retryAfterSeconds);
    }
  }

  async function tryDeliverInvite(event: InviteIssuedEvent): Promise<boolean> {
    if (!deps.deliverInvite) {
      return false;
    }

    try {
      return await deps.deliverInvite(event);
    } catch (error) {
      console.error(
        `[team] failed to enqueue invite email for invitation ${event.invitationId}: ${redactMailError(error)}`,
      );
      return false;
    }
  }

  return {
    async overview() {
      const currentTime = now();
      const [members, invitations] = await Promise.all([
        deps.repository.listMembers(),
        deps.repository.listPendingInvitations(currentTime),
      ]);

      return {
        members: members.map(toTeamMember),
        invitations: invitations.map(toTeamInvitation),
      };
    },

    async inviteUser(inviter, input) {
      const email = normalizeEmail(input.email);
      const existing = await deps.repository.findUserByEmail(email);
      if (existing) {
        if (existing.disabledAt === null) {
          throw new TeamConflictError("A user with this email already exists.");
        }
        throw new TeamConflictError("A disabled account already exists for this email.");
      }

      enforceInviteRateLimit(email);

      const currentTime = now();
      const { token, tokenHash } = createInviteToken();
      const expiresAt = inviteTokenExpiry(currentTime);

      const record = await deps.repository.createOrReplacePendingInvitation({
        email,
        role: input.role,
        tokenHash,
        invitedByUserId: inviter.userId,
        expiresAt,
        now: currentTime,
      });

      const invitation = toTeamInvitation(record);
      const inviteUrl = buildInviteUrl(deps.baseUrl(), token);
      const emailed = await tryDeliverInvite({
        invitationId: invitation.id,
        email: invitation.email,
        role: invitation.role,
        inviteUrl,
        expiresAt: invitation.expiresAt,
        invitedByName: inviter.name,
        invitedByEmail: inviter.email,
      });

      await safeRecordAudit(deps.audit, {
        actor: { userId: inviter.userId, email: inviter.email },
        category: "users",
        action: "user.invited",
        targetType: "invitation",
        targetId: invitation.id,
        targetLabel: invitation.email,
        scope: "team",
        beforeValue: null,
        afterValue: invitation.role,
        affectedCount: 1,
        metadata: {
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
          emailed,
        },
      });

      return { invitation, inviteUrl, emailed };
    },

    async resendInvitation(inviter, invitationId) {
      const existing = await deps.repository.findInvitationById(invitationId);
      if (!existing || existing.acceptedAt !== null) {
        throw new TeamNotFoundError("Invitation not found.");
      }

      enforceInviteRateLimit(existing.email);

      const currentTime = now();
      const { token, tokenHash } = createInviteToken();
      const expiresAt = inviteTokenExpiry(currentTime);

      const updated = await deps.repository.rotateInvitationToken(
        invitationId,
        tokenHash,
        expiresAt,
        currentTime,
      );
      if (!updated) {
        throw new TeamNotFoundError("Invitation not found.");
      }

      const invitation = toTeamInvitation(updated);
      const inviteUrl = buildInviteUrl(deps.baseUrl(), token);
      const emailed = await tryDeliverInvite({
        invitationId: invitation.id,
        email: invitation.email,
        role: invitation.role,
        inviteUrl,
        expiresAt: invitation.expiresAt,
        invitedByName: inviter.name,
        invitedByEmail: inviter.email,
      });

      await safeRecordAudit(deps.audit, {
        actor: { userId: inviter.userId, email: inviter.email },
        category: "users",
        action: "user.invitation.resent",
        targetType: "invitation",
        targetId: invitation.id,
        targetLabel: invitation.email,
        scope: "team",
        beforeValue: existing.expiresAt.toISOString(),
        afterValue: invitation.expiresAt,
        affectedCount: 1,
        metadata: {
          email: invitation.email,
          role: invitation.role,
          emailed,
        },
      });

      return { invitation, inviteUrl, emailed };
    },

    async cancelInvitation(invitationId, actor) {
      const existing = await deps.repository.findInvitationById(invitationId);
      const deleted = await deps.repository.deletePendingInvitation(invitationId);
      if (deleted) {
        await safeRecordAudit(deps.audit, {
          actor,
          category: "users",
          action: "user.invitation.cancelled",
          targetType: "invitation",
          targetId: invitationId,
          targetLabel: existing?.email ?? invitationId,
          scope: "team",
          beforeValue: existing ? `pending (${existing.role})` : "pending",
          afterValue: "cancelled",
          affectedCount: 1,
          metadata: existing ? { email: existing.email, role: existing.role } : null,
        });
      }
      return deleted;
    },

    async previewInvitation(token) {
      const trimmed = token.trim();
      if (!trimmed) {
        throw new TeamInvitationError("invalid", "Invitation not found.");
      }

      const record = await deps.repository.findInvitationByTokenHash(hashInviteToken(trimmed));
      if (!record) {
        throw new TeamInvitationError("invalid", "Invitation not found.");
      }
      if (record.acceptedAt !== null) {
        throw new TeamInvitationError("used", "This invitation has already been used.");
      }
      if (record.expiresAt.getTime() <= now().getTime()) {
        throw new TeamInvitationError("expired", "This invitation has expired.");
      }

      return {
        email: record.email,
        role: record.role,
        expiresAt: record.expiresAt.toISOString(),
      };
    },

    async acceptInvitation(input) {
      const name = input.name.trim();
      if (name.length < 2 || name.length > 80) {
        throw new TeamValidationError("Enter a valid name.");
      }
      if (input.password.length < 10 || input.password.length > 128) {
        throw new TeamValidationError("Use between 10 and 128 characters for your password.");
      }

      const tokenHash = hashInviteToken(input.token.trim());
      const passwordHash = await deps.hashPassword(input.password);
      const result = await deps.repository.acceptInvitation({
        tokenHash,
        name,
        passwordHash,
        now: now(),
        generateId,
      });

      if (result.status === "invalid") {
        throw new TeamInvitationError("invalid", "Invitation not found.");
      }
      if (result.status === "used") {
        throw new TeamInvitationError("used", "This invitation has already been used.");
      }
      if (result.status === "expired") {
        throw new TeamInvitationError("expired", "This invitation has expired.");
      }
      if (result.status === "email_exists") {
        throw new TeamConflictError("An account with this email already exists.");
      }

      await safeRecordAudit(deps.audit, {
        actor: { userId: result.user.id, email: result.user.email },
        category: "users",
        action: "user.invitation.accepted",
        targetType: "user",
        targetId: result.user.id,
        targetLabel: result.user.email,
        scope: "user",
        beforeValue: "invited",
        afterValue: result.user.role,
        affectedCount: 1,
        metadata: {
          userName: result.user.name,
          email: result.user.email,
          role: result.user.role,
        },
      });

      return result.user;
    },

    async updateRole(input, actor) {
      const result = await deps.repository.updateUserRole(input.userId, input.role, now());

      if (result.status === "not_found") {
        throw new TeamNotFoundError("User not found.");
      }
      if (result.status === "disabled") {
        throw new TeamConflictError("Disabled accounts cannot change roles.");
      }
      if (result.status === "last_admin") {
        throw new TeamConflictError("Cannot demote the last active admin.");
      }

      if (result.previousRole === undefined || result.previousRole !== result.member.role) {
        await safeRecordAudit(deps.audit, {
          actor,
          category: "users",
          action: "user.role.updated",
          targetType: "user",
          targetId: result.member.id,
          targetLabel: result.member.email,
          scope: "user",
          beforeValue: result.previousRole ?? null,
          afterValue: result.member.role,
          affectedCount: 1,
          metadata: {
            userName: result.member.name,
            email: result.member.email,
            previousRole: result.previousRole ?? null,
            role: result.member.role,
          },
        });
      }

      return toTeamMember(result.member);
    },

    async resetPassword(input, actor) {
      if (input.newPassword.length < 10 || input.newPassword.length > 128) {
        throw new TeamValidationError("Use between 10 and 128 characters for the password.");
      }

      const passwordHash = await deps.hashPassword(input.newPassword);
      const result = await deps.repository.resetUserPassword(
        input.userId,
        passwordHash,
        now(),
        generateId,
      );

      if (result.status === "not_found") {
        throw new TeamNotFoundError("User not found.");
      }
      if (result.status === "disabled") {
        throw new TeamConflictError("Cannot reset password for a disabled account.");
      }

      await safeRecordAudit(deps.audit, {
        actor,
        category: "users",
        action: "user.password.reset",
        targetType: "user",
        targetId: input.userId,
        targetLabel: result.email ?? input.userId,
        scope: "user",
        beforeValue: null,
        afterValue: "password_reset",
        affectedCount: 1,
        metadata: {
          email: result.email ?? null,
          userName: result.name ?? null,
          sessionsRevoked: true,
        },
      });
    },

    async disableUser(userId, actor) {
      const result = await deps.repository.disableUser(userId, now());

      if (result.status === "not_found") {
        throw new TeamNotFoundError("User not found.");
      }
      if (result.status === "last_admin") {
        throw new TeamConflictError("Cannot remove or disable the last active admin.");
      }

      if (!result.wasAlreadyDisabled) {
        await safeRecordAudit(deps.audit, {
          actor,
          category: "users",
          action: "user.disabled",
          targetType: "user",
          targetId: result.member.id,
          targetLabel: result.member.email,
          scope: "user",
          beforeValue: "active",
          afterValue: "disabled",
          affectedCount: 1,
          metadata: {
            userName: result.member.name,
            email: result.member.email,
            role: result.member.role,
          },
        });
      }

      return toTeamMember(result.member);
    },
  };
}
