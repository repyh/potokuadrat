import type {
  IssuedUserInvite,
  TeamInvitation,
  TeamMember,
  UserRole,
  UserStatus,
} from "@/contracts/team";

import { formatDay, formatRelative } from "./format";

export const MIN_USER_PASSWORD_LENGTH = 12;
export const MAX_USER_PASSWORD_LENGTH = 128;

export const SETTINGS_SUBNAV_ITEMS = [
  { id: "branding", label: "Branding & Settings", href: "/admin/settings" },
  { id: "users", label: "Users", href: "/admin/settings/users" },
  { id: "audit", label: "Audit log", href: "/admin/settings/audit" },
] as const;

export interface RoleChoiceOption {
  value: UserRole;
  label: string;
  description: string;
}

export const USER_ROLE_OPTIONS: readonly RoleChoiceOption[] = [
  {
    value: "member",
    label: "Member",
    description: "Can create albums and manage shares for their own albums",
  },
  {
    value: "admin",
    label: "Admin",
    description:
      "Full access: Drive setup, organization settings, users, audit log, and all albums",
  },
];

export interface ActionGuardResult {
  allowed: boolean;
  reason: string | null;
}

export interface IssuedInviteNotice {
  tone: "success" | "warning";
  title: string;
  message: string;
  requiresManualShare: boolean;
}

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getUserInitial(name: string, email: string): string {
  const fromName = name.trim().charAt(0);
  if (fromName) {
    return fromName.toUpperCase();
  }
  const fromEmail = email.trim().charAt(0);
  if (fromEmail) {
    return fromEmail.toUpperCase();
  }
  return "U";
}

export function formatUserRole(role: UserRole): string {
  return role === "admin" ? "Admin" : "Member";
}

export function formatUserStatus(status: UserStatus): string {
  return status === "active" ? "Active" : "Disabled";
}

/**
 * Formats a member's last active timestamp for SSR + hydration consistency.
 * Returns `"Never"` when the user has not signed in yet.
 */
export function formatLastActive(lastActiveAt: string | null, now: number): string {
  if (!lastActiveAt) {
    return "Never";
  }

  const timestamp = new Date(lastActiveAt).getTime();
  if (Number.isNaN(timestamp)) {
    return "Never";
  }

  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < WEEK_MS) {
    return formatRelative(lastActiveAt, now);
  }

  return formatDay(lastActiveAt);
}

/** Formats remaining lifetime for a pending invitation relative to `now`. */
export function formatInviteExpiry(expiresAt: string, now: number): string {
  const expiryTime = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryTime)) {
    return "Expiry unknown";
  }

  const remaining = expiryTime - now;
  if (remaining <= 0) {
    return "Expired";
  }

  if (remaining < HOUR_MS) {
    return "Expires in < 1h";
  }

  if (remaining < DAY_MS) {
    const hours = Math.ceil(remaining / HOUR_MS);
    return `Expires in ${hours}h`;
  }

  const days = Math.ceil(remaining / DAY_MS);
  return `Expires in ${days} ${days === 1 ? "day" : "days"}`;
}

export function formatInviteMeta(invitation: TeamInvitation, now: number): string {
  const parts: string[] = [];

  if (invitation.invitedByEmail) {
    parts.push(`Invited by ${invitation.invitedByEmail}`);
  }

  const sent = formatRelative(invitation.createdAt, now);
  if (sent !== "—") {
    parts.push(`Sent ${sent}`);
  }

  parts.push(formatInviteExpiry(invitation.expiresAt, now));

  return parts.join(" · ");
}

export function countActiveAdmins(members: readonly TeamMember[]): number {
  return members.filter(
    (member) => member.status === "active" && member.role === "admin",
  ).length;
}

export function isLastActiveAdmin(
  member: TeamMember,
  members: readonly TeamMember[],
): boolean {
  return (
    member.status === "active" &&
    member.role === "admin" &&
    countActiveAdmins(members) <= 1
  );
}

export function canChangeMemberRole(
  member: TeamMember,
  members: readonly TeamMember[],
): ActionGuardResult {
  if (member.status === "disabled") {
    return {
      allowed: false,
      reason: "Disabled accounts cannot change roles.",
    };
  }

  if (isLastActiveAdmin(member, members)) {
    return {
      allowed: false,
      reason: "Cannot demote the last active admin.",
    };
  }

  return { allowed: true, reason: null };
}

export function canRemoveMember(
  member: TeamMember,
  members: readonly TeamMember[],
): ActionGuardResult {
  if (member.status === "disabled") {
    return {
      allowed: false,
      reason: "This account is already disabled.",
    };
  }

  if (isLastActiveAdmin(member, members)) {
    return {
      allowed: false,
      reason: "Cannot remove the last active admin.",
    };
  }

  return { allowed: true, reason: null };
}

export function canResetMemberPassword(member: TeamMember): ActionGuardResult {
  if (member.status === "disabled") {
    return {
      allowed: false,
      reason: "Cannot reset password for a disabled account.",
    };
  }

  return { allowed: true, reason: null };
}

export function validateInviteEmail(rawEmail: string): string | null {
  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return "Enter an email address.";
  }
  if (trimmed.length > 254 || !EMAIL_PATTERN.test(trimmed)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validateResetPassword(
  password: string,
  confirmPassword?: string,
): string | null {
  if (password.length < MIN_USER_PASSWORD_LENGTH) {
    return `Use at least ${MIN_USER_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_USER_PASSWORD_LENGTH) {
    return `Keep the password under ${MAX_USER_PASSWORD_LENGTH} characters.`;
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return "Passwords do not match.";
  }
  return null;
}

export function getInviteSubmitLabel(smtpConfigured: boolean): string {
  return smtpConfigured ? "Send invite" : "Create invite link";
}

export function formatIssuedInviteNotice(
  issued: IssuedUserInvite,
  mode: "created" | "resent" = "created",
): IssuedInviteNotice {
  if (issued.emailed) {
    if (mode === "resent") {
      return {
        tone: "success",
        title: "Invitation email resent",
        message: `Invitation email sent to ${issued.invitation.email}. The previous link has been replaced.`,
        requiresManualShare: false,
      };
    }
    return {
      tone: "success",
      title: "Invitation email sent",
      message: `Invitation email sent to ${issued.invitation.email}. You can also copy the 7-day invite link below.`,
      requiresManualShare: false,
    };
  }

  return {
    tone: "warning",
    title: mode === "resent" ? "New invite link ready" : "Invite link ready",
    message:
      "SMTP is not configured — copy and share this 7-day invite link manually:",
    requiresManualShare: true,
  };
}

export function upsertTeamMember(
  members: readonly TeamMember[],
  updated: TeamMember,
): TeamMember[] {
  const exists = members.some((member) => member.id === updated.id);
  if (!exists) {
    return [...members, updated];
  }
  return members.map((member) => (member.id === updated.id ? updated : member));
}

export function upsertPendingInvitation(
  invitations: readonly TeamInvitation[],
  next: TeamInvitation,
): TeamInvitation[] {
  const normalizedEmail = next.email.trim().toLowerCase();
  const filtered = invitations.filter(
    (item) =>
      item.id !== next.id && item.email.trim().toLowerCase() !== normalizedEmail,
  );
  return [next, ...filtered];
}

export function removePendingInvitation(
  invitations: readonly TeamInvitation[],
  invitationId: string,
): TeamInvitation[] {
  return invitations.filter((item) => item.id !== invitationId);
}

export function extractApiError(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const candidate = body as { error?: unknown; message?: unknown };
    if (typeof candidate.error === "string" && candidate.error.trim()) {
      return candidate.error.trim();
    }
    if (typeof candidate.message === "string" && candidate.message.trim()) {
      return candidate.message.trim();
    }
  }
  return fallback;
}
