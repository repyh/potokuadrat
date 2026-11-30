"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

import {
  USER_ROLES,
  type IssuedUserInvite,
  type TeamInvitation,
  type TeamMember,
  type TeamOverviewResponse,
  type UserRole,
} from "@/contracts/team";
import {
  Alert,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  type AlertTone,
} from "@/components/ui";

import { InviteUserDialog } from "./invite-user-dialog";
import {
  MAX_USER_PASSWORD_LENGTH,
  MIN_USER_PASSWORD_LENGTH,
  SETTINGS_SUBNAV_ITEMS,
  canChangeMemberRole,
  canRemoveMember,
  canResetMemberPassword,
  extractApiError,
  formatInviteMeta,
  formatIssuedInviteNotice,
  formatLastActive,
  formatUserRole,
  formatUserStatus,
  getUserInitial,
  removePendingInvitation,
  upsertPendingInvitation,
  upsertTeamMember,
  validateResetPassword,
} from "./team-users";

import "./team-users.css";

export interface UsersManagementViewProps {
  initialOverview: TeamOverviewResponse;
  currentUserId: string;
  smtpConfigured: boolean;
  /** Server timestamp so relative timestamps match between SSR and hydration. */
  now: number;
}

const ROLE_SELECT_OPTIONS = USER_ROLES.map((role) => ({
  value: role,
  label: formatUserRole(role),
}));

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 3v10M3 8h10"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg
      className="team-invitation-icon"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1.75"
        y="3.25"
        width="12.5"
        height="9.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M2.25 4l5.75 4.25L13.75 4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function UsersManagementView({
  initialOverview,
  currentUserId,
  smtpConfigured,
  now,
}: UsersManagementViewProps) {
  const [members, setMembers] = useState<TeamMember[]>(initialOverview.members);
  const [invitations, setInvitations] = useState<TeamInvitation[]>(
    initialOverview.invitations,
  );

  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState<{
    id: string;
    action: "resend" | "cancel";
  } | null>(null);

  const [resetTarget, setResetTarget] = useState<TeamMember | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [removingUser, setRemovingUser] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    tone: AlertTone;
    title: string;
    message: string;
  } | null>(null);

  const [resentInvite, setResentInvite] = useState<IssuedUserInvite | null>(null);
  const [copiedResent, setCopiedResent] = useState(false);
  const [copyResentError, setCopyResentError] = useState<string | null>(null);

  const activeCount = members.filter((m) => m.status === "active").length;

  const handleRoleChange = async (member: TeamMember, nextRole: UserRole) => {
    if (member.role === nextRole || roleBusyId !== null) {
      return;
    }

    setRoleBusyId(member.id);
    setFeedback(null);

    try {
      const response = await fetch(`/api/admin/team/users/${encodeURIComponent(member.id)}/role`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });

      const body = (await response.json().catch(() => null)) as {
        member?: TeamMember;
        error?: string;
      } | null;

      if (!response.ok || !body?.member) {
        setFeedback({
          tone: "danger",
          title: "Could not update role",
          message: extractApiError(body, "Could not update the user role."),
        });
        return;
      }

      setMembers((prev) => upsertTeamMember(prev, body.member!));
      setFeedback({
        tone: "success",
        title: "Role updated",
        message: `${body.member.name} is now ${formatUserRole(body.member.role)}.`,
      });
    } catch {
      setFeedback({
        tone: "danger",
        title: "Could not update role",
        message: "Network error while updating the user role.",
      });
    } finally {
      setRoleBusyId(null);
    }
  };

  const openResetDialog = (member: TeamMember) => {
    setResetTarget(member);
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setResetError(null);
  };

  const closeResetDialog = () => {
    if (resettingPassword) {
      return;
    }
    setResetTarget(null);
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setResetError(null);
  };

  const handleResetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resetTarget || resettingPassword) {
      return;
    }

    const validationError = validateResetPassword(newPassword, confirmPassword);
    if (validationError) {
      setResetError(validationError);
      return;
    }

    setResettingPassword(true);
    setResetError(null);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/admin/team/users/${encodeURIComponent(resetTarget.id)}/reset-password`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ newPassword }),
        },
      );

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        setResetError(extractApiError(body, "Could not reset the user password."));
        return;
      }

      const targetName = resetTarget.name;
      const targetEmail = resetTarget.email;
      setResetTarget(null);
      setNewPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setFeedback({
        tone: "success",
        title: "Password reset",
        message: `Updated password for ${targetName} (${targetEmail}). Active sessions were signed out.`,
      });
    } catch {
      setResetError("Network error while resetting the password. Try again.");
    } finally {
      setResettingPassword(false);
    }
  };

  const openRemoveDialog = (member: TeamMember) => {
    setRemoveTarget(member);
    setRemoveError(null);
  };

  const closeRemoveDialog = () => {
    if (removingUser) {
      return;
    }
    setRemoveTarget(null);
    setRemoveError(null);
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget || removingUser) {
      return;
    }

    setRemovingUser(true);
    setRemoveError(null);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/admin/team/users/${encodeURIComponent(removeTarget.id)}`,
        { method: "DELETE" },
      );

      const body = (await response.json().catch(() => null)) as {
        member?: TeamMember;
        error?: string;
      } | null;

      if (!response.ok || !body?.member) {
        setRemoveError(extractApiError(body, "Could not disable the user."));
        return;
      }

      const updated = body.member;
      setMembers((prev) => upsertTeamMember(prev, updated));
      setRemoveTarget(null);
      setFeedback({
        tone: "success",
        title: "User removed",
        message: `${updated.name} (${updated.email}) is now disabled. Existing albums and shares remain intact.`,
      });
    } catch {
      setRemoveError("Network error while disabling the user. Try again.");
    } finally {
      setRemovingUser(false);
    }
  };

  const handleInvited = (issued: IssuedUserInvite) => {
    setInvitations((prev) => upsertPendingInvitation(prev, issued.invitation));
    setResentInvite(null);
  };

  const handleResendInvitation = async (invitation: TeamInvitation) => {
    if (inviteBusy !== null) {
      return;
    }

    setInviteBusy({ id: invitation.id, action: "resend" });
    setFeedback(null);
    setCopyResentError(null);

    try {
      const response = await fetch(
        `/api/admin/team/invitations/${encodeURIComponent(invitation.id)}/resend`,
        { method: "POST" },
      );

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !body || typeof body !== "object" || !("inviteUrl" in body)) {
        setFeedback({
          tone: "danger",
          title: "Could not resend invitation",
          message: extractApiError(body, "Could not resend the invitation."),
        });
        return;
      }

      const issued = body as IssuedUserInvite;
      setInvitations((prev) => upsertPendingInvitation(prev, issued.invitation));
      setResentInvite(issued);
      setCopiedResent(false);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Could not resend invitation",
        message: "Network error while resending the invitation.",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  const handleCancelInvitation = async (invitation: TeamInvitation) => {
    if (inviteBusy !== null) {
      return;
    }

    setInviteBusy({ id: invitation.id, action: "cancel" });
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/admin/team/invitations/${encodeURIComponent(invitation.id)}`,
        { method: "DELETE" },
      );

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          title: "Could not cancel invitation",
          message: extractApiError(body, "Could not cancel the invitation."),
        });
        return;
      }

      setInvitations((prev) => removePendingInvitation(prev, invitation.id));
      if (resentInvite?.invitation.id === invitation.id) {
        setResentInvite(null);
      }
      setFeedback({
        tone: "success",
        title: "Invitation cancelled",
        message: `Cancelled the pending invitation for ${invitation.email}.`,
      });
    } catch {
      setFeedback({
        tone: "danger",
        title: "Could not cancel invitation",
        message: "Network error while cancelling the invitation.",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  const handleCopyResentUrl = async () => {
    if (!resentInvite) {
      return;
    }
    setCopyResentError(null);
    try {
      await navigator.clipboard.writeText(resentInvite.inviteUrl);
      setCopiedResent(true);
      window.setTimeout(() => setCopiedResent(false), 2000);
    } catch {
      setCopyResentError("Clipboard access was blocked. Copy the link from the box below.");
    }
  };

  const resentNotice = resentInvite
    ? formatIssuedInviteNotice(resentInvite, "resent")
    : null;
  const removeGuard = removeTarget ? canRemoveMember(removeTarget, members) : null;

  return (
    <section className="admin-page" aria-labelledby="users-heading">
      <header className="admin-page-header">
        <div>
          <div className="admin-page-title">
            <h1 id="users-heading">Users &amp; roles</h1>
            <span className="admin-page-sub" aria-label={`${activeCount} active users`}>
              {activeCount}
            </span>
          </div>
          <p className="team-header-lede">
            Admins manage Drive, settings, users, and every album. Members manage their own
            albums.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          iconRight={<PlusIcon />}
          onClick={() => setInviteOpen(true)}
        >
          Invite user
        </Button>
      </header>

      <nav className="team-settings-nav" aria-label="Settings sections">
        {SETTINGS_SUBNAV_ITEMS.map((item) => {
          const isActive = item.id === "users";
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`team-settings-nav-link ${isActive ? "is-active" : ""}`.trim()}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {feedback && (
        <Alert
          tone={feedback.tone}
          title={feedback.title}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.message}
        </Alert>
      )}

      {resentInvite && resentNotice && (
        <Alert
          tone={resentNotice.tone}
          title={resentNotice.title}
          onDismiss={() => {
            setResentInvite(null);
            setCopyResentError(null);
          }}
        >
          <p style={{ margin: 0 }}>{resentNotice.message}</p>
          <div className="team-issued-box">
            <div className="team-invite-link-row">
              <Input
                aria-label="Resent invitation link"
                value={resentInvite.inviteUrl}
                readOnly
                className="team-invite-link-input"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="secondary"
                size="md"
                onClick={() => void handleCopyResentUrl()}
              >
                {copiedResent ? "Copied" : "Copy invite link"}
              </Button>
            </div>
            {copyResentError && (
              <p className="ui-field-error" role="alert" style={{ margin: 0 }}>
                <span>{copyResentError}</span>
              </p>
            )}
          </div>
        </Alert>
      )}

      <div className="team-members-section">
        {members.length === 0 ? (
          <EmptyState
            title="No team members yet"
            description="Invite a photographer or studio admin to share access to this workspace."
            action={
              <Button variant="secondary" onClick={() => setInviteOpen(true)}>
                Invite user
              </Button>
            }
          />
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table" aria-label="Team members">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last active</th>
                  <th scope="col" className="ui-table-num">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => {
                  const isSelf = member.id === currentUserId;
                  const isDisabled = member.status === "disabled";
                  const roleGuard = canChangeMemberRole(member, members);
                  const resetGuard = canResetMemberPassword(member);
                  const deleteGuard = canRemoveMember(member, members);
                  const roleUpdating = roleBusyId === member.id;
                  const initial = getUserInitial(member.name, member.email);
                  const lastActive = formatLastActive(member.lastActiveAt, now);

                  return (
                    <tr key={member.id}>
                      <td>
                        <div className="team-user-cell">
                          <span
                            className={`team-avatar ${isDisabled ? "is-disabled" : ""}`.trim()}
                            aria-hidden="true"
                          >
                            {initial}
                          </span>
                          <div className="team-user-identity">
                            <span className="team-user-name-row">
                              <span
                                className={`team-user-name ${isDisabled ? "is-disabled" : ""}`.trim()}
                              >
                                {member.name}
                              </span>
                              {isSelf && <span className="team-you-tag">You</span>}
                            </span>
                            <span className="team-user-email">{member.email}</span>
                          </div>
                        </div>
                      </td>

                      <td className="team-role-cell">
                        <Select
                          aria-label={`Role for ${member.name}`}
                          value={member.role}
                          options={ROLE_SELECT_OPTIONS}
                          disabled={!roleGuard.allowed || roleUpdating}
                          title={roleGuard.reason ?? undefined}
                          className="team-role-select"
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            void handleRoleChange(member, nextRole);
                          }}
                        />
                      </td>

                      <td>
                        <span
                          className={`team-status-pill ${
                            isDisabled ? "is-disabled" : "is-active"
                          }`.trim()}
                        >
                          <span className="team-status-dot" aria-hidden="true" />
                          <span>{formatUserStatus(member.status)}</span>
                        </span>
                      </td>

                      <td>
                        <span
                          className="team-last-active"
                          title={member.lastActiveAt ?? undefined}
                        >
                          {lastActive}
                        </span>
                      </td>

                      <td className="ui-table-num">
                        <div className="team-row-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!resetGuard.allowed}
                            title={resetGuard.reason ?? undefined}
                            onClick={() => openResetDialog(member)}
                          >
                            Reset password
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="team-remove-btn"
                            disabled={!deleteGuard.allowed}
                            title={deleteGuard.reason ?? undefined}
                            onClick={() => openRemoveDialog(member)}
                          >
                            Remove user
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <section
        className="team-invitations-panel"
        aria-labelledby="pending-invitations-heading"
      >
        <header className="team-invitations-head">
          <div className="team-invitations-title-group">
            <h2 id="pending-invitations-heading" className="team-invitations-heading">
              Pending invitations
            </h2>
            <span className="team-invitations-count">{invitations.length}</span>
          </div>
        </header>

        {invitations.length === 0 ? (
          <div className="team-invitations-empty">
            <p>No pending invitations. Invited users will appear here until they join.</p>
            <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
              Invite user
            </Button>
          </div>
        ) : (
          <ul className="team-invitations-list">
            {invitations.map((invitation) => {
              const isResending =
                inviteBusy?.id === invitation.id && inviteBusy.action === "resend";
              const isCancelling =
                inviteBusy?.id === invitation.id && inviteBusy.action === "cancel";
              const rowDisabled = inviteBusy !== null;

              return (
                <li key={invitation.id} className="team-invitation-row">
                  <div className="team-invitation-main">
                    <MailIcon />
                    <div className="team-invitation-copy">
                      <div className="team-invitation-email-line">
                        <span className="team-invitation-email">{invitation.email}</span>
                        <span
                          className={`team-role-badge ${
                            invitation.role === "admin" ? "is-admin" : ""
                          }`.trim()}
                        >
                          {formatUserRole(invitation.role)}
                        </span>
                      </div>
                      <span className="team-invitation-meta">
                        {formatInviteMeta(invitation, now)}
                      </span>
                    </div>
                  </div>

                  <div className="team-invitation-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isResending}
                      disabled={rowDisabled}
                      onClick={() => void handleResendInvitation(invitation)}
                    >
                      Resend
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={isCancelling}
                      disabled={rowDisabled}
                      onClick={() => void handleCancelInvitation(invitation)}
                    >
                      Cancel
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <InviteUserDialog
        open={inviteOpen}
        smtpConfigured={smtpConfigured}
        onClose={() => setInviteOpen(false)}
        onInvited={handleInvited}
      />

      <Dialog
        open={resetTarget !== null}
        onClose={closeResetDialog}
        title="Reset user password"
        description="Set a new temporary password. All active sessions for this account will be signed out."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={closeResetDialog}
              disabled={resettingPassword}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="reset-user-password-form"
              variant="primary"
              loading={resettingPassword}
              disabled={resettingPassword}
            >
              Reset password
            </Button>
          </>
        }
      >
        {resetTarget && (
          <form
            id="reset-user-password-form"
            className="team-dialog-form"
            onSubmit={(e) => void handleResetPassword(e)}
            noValidate
          >
            <p className="team-confirm-subject">
              <strong>{resetTarget.name}</strong>
              <span>
                {resetTarget.email} · {formatUserRole(resetTarget.role)}
              </span>
            </p>

            {resetError && (
              <Alert tone="danger" title="Could not reset password">
                {resetError}
              </Alert>
            )}

            <Field
              htmlFor="reset-user-new-password"
              label="New password"
              hint={`At least ${MIN_USER_PASSWORD_LENGTH} characters.`}
            >
              <Input
                id="reset-user-new-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={MIN_USER_PASSWORD_LENGTH}
                maxLength={MAX_USER_PASSWORD_LENGTH}
                value={newPassword}
                disabled={resettingPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (resetError) {
                    setResetError(null);
                  }
                }}
                suffix={
                  <button
                    type="button"
                    className="team-password-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                }
                required
              />
            </Field>

            <Field htmlFor="reset-user-confirm-password" label="Confirm new password">
              <Input
                id="reset-user-confirm-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={MIN_USER_PASSWORD_LENGTH}
                maxLength={MAX_USER_PASSWORD_LENGTH}
                value={confirmPassword}
                disabled={resettingPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (resetError) {
                    setResetError(null);
                  }
                }}
                required
              />
            </Field>
          </form>
        )}
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onClose={closeRemoveDialog}
        title="Remove user?"
        description="This disables the account and revokes active sessions immediately. Their albums and shares stay intact."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={closeRemoveDialog}
              disabled={removingUser}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={removingUser}
              disabled={removingUser || (removeGuard !== null && !removeGuard.allowed)}
              onClick={() => void handleConfirmRemove()}
            >
              Remove user
            </Button>
          </>
        }
      >
        {removeTarget && (
          <div className="team-dialog-form">
            <p className="team-confirm-subject">
              <strong>{removeTarget.name}</strong>
              <span>
                {removeTarget.email} · {formatUserRole(removeTarget.role)}
              </span>
            </p>

            {removeGuard && !removeGuard.allowed && removeGuard.reason && (
              <Alert tone="warning" title="Cannot remove user">
                {removeGuard.reason}
              </Alert>
            )}

            {removeError && (
              <Alert tone="danger" title="Could not remove user">
                {removeError}
              </Alert>
            )}
          </div>
        )}
      </Dialog>
    </section>
  );
}
