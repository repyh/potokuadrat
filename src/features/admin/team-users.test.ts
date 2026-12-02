import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { IssuedUserInvite, TeamInvitation, TeamMember } from "@/contracts/team";
import SettingsUsersLoading from "@/app/admin/settings/users/loading";

import { InviteUserDialog } from "./invite-user-dialog";
import {
  MIN_USER_PASSWORD_LENGTH,
  canChangeMemberRole,
  canRemoveMember,
  canResetMemberPassword,
  countActiveAdmins,
  extractApiError,
  formatInviteExpiry,
  formatInviteMeta,
  formatIssuedInviteNotice,
  formatLastActive,
  formatUserRole,
  formatUserStatus,
  getInviteSubmitLabel,
  getUserInitial,
  isLastActiveAdmin,
  removePendingInvitation,
  upsertPendingInvitation,
  upsertTeamMember,
  validateInviteEmail,
  validateResetPassword,
} from "./team-users";
import { UsersManagementView } from "./users-management-view";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

const ACTIVE_ADMIN: TeamMember = {
  id: "user-admin-1",
  name: "Christopher",
  email: "christopher@studio.com",
  role: "admin",
  status: "active",
  lastActiveAt: "2026-11-30T10:00:00.000Z",
  createdAt: "2026-11-01T08:00:00.000Z",
};

const SECOND_ADMIN: TeamMember = {
  id: "user-admin-2",
  name: "Nadia",
  email: "nadia@studio.com",
  role: "admin",
  status: "active",
  lastActiveAt: null,
  createdAt: "2026-11-05T08:00:00.000Z",
};

const DISABLED_ADMIN: TeamMember = {
  id: "user-admin-disabled",
  name: "Former Admin",
  email: "former@studio.com",
  role: "admin",
  status: "disabled",
  lastActiveAt: "2026-10-01T08:00:00.000Z",
  createdAt: "2026-09-01T08:00:00.000Z",
};

const ACTIVE_MEMBER: TeamMember = {
  id: "user-member-1",
  name: "Repyh",
  email: "repyh@studio.com",
  role: "member",
  status: "active",
  lastActiveAt: "2026-11-29T10:00:00.000Z",
  createdAt: "2026-11-10T08:00:00.000Z",
};

const DISABLED_MEMBER: TeamMember = {
  id: "user-member-disabled",
  name: "Vanter",
  email: "vanter@studio.com",
  role: "member",
  status: "disabled",
  lastActiveAt: null,
  createdAt: "2026-11-12T08:00:00.000Z",
};

const PENDING_INVITE: TeamInvitation = {
  id: "inv-1",
  email: "dewi@studio.com",
  role: "member",
  invitedByEmail: "christopher@studio.com",
  createdAt: "2026-11-29T12:00:00.000Z",
  expiresAt: "2026-12-06T12:00:00.000Z",
};

describe("team-users formatting and validation helpers", () => {
  it("derives circular avatar initials from name, falling back to email and U", () => {
    expect(getUserInitial("Christopher", "c@studio.com")).toBe("C");
    expect(getUserInitial("  ", "dewi@studio.com")).toBe("D");
    expect(getUserInitial("", "")).toBe("U");
  });

  it("formats roles, statuses, and last active timestamps consistently", () => {
    expect(formatUserRole("admin")).toBe("Admin");
    expect(formatUserRole("member")).toBe("Member");
    expect(formatUserStatus("active")).toBe("Active");
    expect(formatUserStatus("disabled")).toBe("Disabled");

    expect(formatLastActive(null, NOW)).toBe("Never");
    expect(formatLastActive("invalid-date", NOW)).toBe("Never");
    expect(formatLastActive("2026-11-30T10:00:00.000Z", NOW)).toBe("2h ago");
    expect(formatLastActive("2026-11-29T10:00:00.000Z", NOW)).toBe("yesterday");
    expect(formatLastActive("2026-11-01T10:00:00.000Z", NOW)).toBe("Nov 1");
  });

  it("formats invitation expiry and inviter metadata", () => {
    expect(formatInviteExpiry("2026-12-06T12:00:00.000Z", NOW)).toBe("Expires in 6 days");
    expect(formatInviteExpiry("2026-12-01T12:00:00.000Z", NOW)).toBe("Expires in 1 day");
    expect(formatInviteExpiry("2026-11-30T17:00:00.000Z", NOW)).toBe("Expires in 5h");
    expect(formatInviteExpiry("2026-11-30T12:30:00.000Z", NOW)).toBe("Expires in < 1h");
    expect(formatInviteExpiry("2026-11-30T11:59:00.000Z", NOW)).toBe("Expired");

    expect(formatInviteMeta(PENDING_INVITE, NOW)).toBe(
      "Invited by christopher@studio.com · Sent yesterday · Expires in 6 days",
    );
    expect(formatInviteMeta({ ...PENDING_INVITE, invitedByEmail: null }, NOW)).toBe(
      "Sent yesterday · Expires in 6 days",
    );
  });

  it("validates invitation emails and 12-char minimum reset passwords", () => {
    expect(validateInviteEmail("")).toBe("Enter an email address.");
    expect(validateInviteEmail("not-an-email")).toBe("Enter a valid email address.");
    expect(validateInviteEmail("dewi@studio.com")).toBeNull();

    expect(validateResetPassword("short11char")).toBe(
      `Use at least ${MIN_USER_PASSWORD_LENGTH} characters.`,
    );
    expect(validateResetPassword("a".repeat(129))).toContain("128");
    expect(validateResetPassword("twelve-chars!", "mismatch-chars")).toBe(
      "Passwords do not match.",
    );
    expect(validateResetPassword("twelve-chars!", "twelve-chars!")).toBeNull();
  });

  it("updates member and invitation collections cleanly and extracts API errors", () => {
    const promoted = upsertTeamMember([ACTIVE_ADMIN, ACTIVE_MEMBER], {
      ...ACTIVE_MEMBER,
      role: "admin",
    });
    expect(promoted.find((m) => m.id === ACTIVE_MEMBER.id)?.role).toBe("admin");

    const replacedInvite: TeamInvitation = {
      ...PENDING_INVITE,
      id: "inv-2",
      email: "DEWI@studio.com",
      role: "admin",
    };
    const nextInvites = upsertPendingInvitation([PENDING_INVITE], replacedInvite);
    expect(nextInvites).toHaveLength(1);
    expect(nextInvites[0]?.id).toBe("inv-2");

    expect(removePendingInvitation(nextInvites, "inv-2")).toEqual([]);
    expect(extractApiError({ error: "Cannot demote the last active admin." }, "Fallback")).toBe(
      "Cannot demote the last active admin.",
    );
    expect(extractApiError({ message: "Rate limited" }, "Fallback")).toBe("Rate limited");
    expect(extractApiError(null, "Fallback")).toBe("Fallback");
  });
});

describe("role guard edge cases", () => {
  it("blocks demoting or removing the last active admin even when disabled admins exist", () => {
    const team = [ACTIVE_ADMIN, DISABLED_ADMIN, ACTIVE_MEMBER, DISABLED_MEMBER];

    expect(countActiveAdmins(team)).toBe(1);
    expect(isLastActiveAdmin(ACTIVE_ADMIN, team)).toBe(true);
    expect(isLastActiveAdmin(DISABLED_ADMIN, team)).toBe(false);

    expect(canChangeMemberRole(ACTIVE_ADMIN, team)).toEqual({
      allowed: false,
      reason: "Cannot demote the last active admin.",
    });
    expect(canRemoveMember(ACTIVE_ADMIN, team)).toEqual({
      allowed: false,
      reason: "Cannot remove the last active admin.",
    });
    expect(canResetMemberPassword(ACTIVE_ADMIN)).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it("allows demoting or removing an admin when another active admin exists", () => {
    const team = [ACTIVE_ADMIN, SECOND_ADMIN, ACTIVE_MEMBER];

    expect(countActiveAdmins(team)).toBe(2);
    expect(isLastActiveAdmin(ACTIVE_ADMIN, team)).toBe(false);
    expect(canChangeMemberRole(ACTIVE_ADMIN, team)).toEqual({
      allowed: true,
      reason: null,
    });
    expect(canRemoveMember(ACTIVE_ADMIN, team)).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it("blocks role change, password reset, and removal for disabled accounts", () => {
    const team = [ACTIVE_ADMIN, SECOND_ADMIN, DISABLED_MEMBER];

    expect(canChangeMemberRole(DISABLED_MEMBER, team).allowed).toBe(false);
    expect(canResetMemberPassword(DISABLED_MEMBER).allowed).toBe(false);
    expect(canRemoveMember(DISABLED_MEMBER, team).allowed).toBe(false);
  });
});

describe("SMTP vs manual invite state formatting", () => {
  const issuedBase: IssuedUserInvite = {
    invitation: PENDING_INVITE,
    inviteUrl: "https://gallery.studio.com/invite?token=abc123",
    emailed: true,
  };

  it("switches submit CTA label based on SMTP configuration", () => {
    expect(getInviteSubmitLabel(true)).toBe("Send invite");
    expect(getInviteSubmitLabel(false)).toBe("Create invite link");
  });

  it("formats emailed invite confirmation when SMTP delivered the invite", () => {
    const created = formatIssuedInviteNotice({ ...issuedBase, emailed: true }, "created");
    expect(created.tone).toBe("success");
    expect(created.requiresManualShare).toBe(false);
    expect(created.message).toContain("Invitation email sent to dewi@studio.com");

    const resent = formatIssuedInviteNotice({ ...issuedBase, emailed: true }, "resent");
    expect(resent.tone).toBe("success");
    expect(resent.title).toBe("Invitation email resent");
    expect(resent.message).toContain("Invitation email sent to dewi@studio.com");
  });

  it("formats manual-copy fallback when SMTP is not configured or delivery failed", () => {
    const created = formatIssuedInviteNotice({ ...issuedBase, emailed: false }, "created");
    expect(created.tone).toBe("warning");
    expect(created.requiresManualShare).toBe(true);
    expect(created.message).toContain(
      "SMTP is not configured — copy and share this 7-day invite link manually:",
    );

    const resent = formatIssuedInviteNotice({ ...issuedBase, emailed: false }, "resent");
    expect(resent.tone).toBe("warning");
    expect(resent.requiresManualShare).toBe(true);
    expect(resent.title).toBe("New invite link ready");
  });
});

describe("UsersManagementView, InviteUserDialog, and loading boundary markup", () => {
  it("renders settings navigation strip, members table, last-admin guards, and pending invitations", () => {
    const markup = renderToStaticMarkup(
      createElement(UsersManagementView, {
        initialOverview: {
          members: [ACTIVE_ADMIN, ACTIVE_MEMBER, DISABLED_MEMBER],
          invitations: [PENDING_INVITE],
        },
        currentUserId: ACTIVE_ADMIN.id,
        smtpConfigured: true,
        now: NOW,
      }),
    );

    expect(markup).toContain("Account Management");
    expect(markup).toContain("Invite user");
    expect(markup).toContain('href="/admin/settings"');
    expect(markup).toContain("Branding &amp; Settings");
    expect(markup).toContain('href="/admin/settings/users"');
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('href="/admin/settings/audit"');
    expect(markup).toContain("Audit log");

    expect(markup).toContain("christopher@studio.com");
    expect(markup).toContain("team-you-tag");
    expect(markup).toContain("Never");
    expect(markup).toContain("Active");
    expect(markup).toContain("Disabled");
    expect(markup).toContain("Cannot demote the last active admin.");
    expect(markup).toContain("Cannot remove the last active admin.");

    expect(markup).toContain("Pending invitations");
    expect(markup).toContain("dewi@studio.com");
    expect(markup).toContain("Resend");
    expect(markup).toContain("Cancel");
  });

  it("renders InviteUserDialog with role cards and SMTP-aware CTA label", () => {
    const smtpMarkup = renderToStaticMarkup(
      createElement(InviteUserDialog, {
        open: true,
        smtpConfigured: true,
        onClose: () => {},
        onInvited: () => {},
      }),
    );
    expect(smtpMarkup).toContain("Send invite");
    expect(smtpMarkup).toContain("Can create albums and manage shares for their own albums");
    expect(smtpMarkup).toContain(
      "Full access: Drive setup, organization settings, users, audit log, and all albums",
    );
    expect(smtpMarkup).toContain("7 days");

    const manualMarkup = renderToStaticMarkup(
      createElement(InviteUserDialog, {
        open: true,
        smtpConfigured: false,
        onClose: () => {},
        onInvited: () => {},
      }),
    );
    expect(manualMarkup).toContain("Create invite link");
    expect(manualMarkup).toContain("SMTP is not configured");
  });

  it("renders SettingsUsersLoading skeleton boundary", () => {
    const loadingMarkup = renderToStaticMarkup(createElement(SettingsUsersLoading));
    expect(loadingMarkup).toContain('aria-label="Loading users and roles"');
    expect(loadingMarkup).toContain('aria-label="Loading team members"');
    expect(loadingMarkup).toContain("Last active");
  });
});
