/**
 * Team member, role, and invitation shapes shared by the server and the UI.
 * `USER_ROLES` mirrors the `user_role` Postgres enum;
 * `src/server/db/schema/enums.test.ts` keeps them in sync.
 */

export const USER_ROLES = ["admin", "member"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "disabled"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  /** Most recent active session timestamp, ISO 8601; null when never signed in. */
  lastActiveAt: string | null;
  /** ISO 8601. */
  createdAt: string;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: UserRole;
  invitedByEmail: string | null;
  /** ISO 8601. */
  expiresAt: string;
  /** ISO 8601. */
  createdAt: string;
}

export interface InviteUserInput {
  email: string;
  role: UserRole;
}

/**
 * Result of issuing a user invitation. Always returns `inviteUrl` so an admin can
 * share it manually when SMTP delivery is unavailable or disabled (`emailed: false`).
 */
export interface IssuedUserInvite {
  invitation: TeamInvitation;
  inviteUrl: string;
  emailed: boolean;
}

export interface UpdateUserRoleInput {
  userId: string;
  role: UserRole;
}

export interface ResetUserPasswordInput {
  userId: string;
  newPassword: string;
}

export interface AcceptInvitationInput {
  token: string;
  name: string;
  password: string;
}

export interface TeamOverviewResponse {
  members: TeamMember[];
  invitations: TeamInvitation[];
}
