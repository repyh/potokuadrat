"use client";

import { useState, type FormEvent } from "react";

import type { IssuedUserInvite, UserRole } from "@/contracts/team";
import { Alert, Button, Dialog, Field, Input } from "@/components/ui";

import {
  USER_ROLE_OPTIONS,
  extractApiError,
  formatIssuedInviteNotice,
  getInviteSubmitLabel,
  validateInviteEmail,
} from "./team-users";

export interface InviteUserDialogProps {
  open: boolean;
  smtpConfigured: boolean;
  onClose: () => void;
  onInvited: (issued: IssuedUserInvite) => void;
}

function MailIcon() {
  return (
    <svg
      className="team-invite-note-icon"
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

function SendIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M14 2L7.5 8.5M14 2l-4.25 12-2.25-5.5L2 6.25 14 2z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InviteUserDialog({
  open,
  smtpConfigured,
  onClose,
  onInvited,
}: InviteUserDialogProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedUserInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const resetForm = () => {
    setEmail("");
    setRole("member");
    setFieldError(null);
    setApiError(null);
    setIssued(null);
    setCopied(false);
    setCopyError(null);
  };

  const handleClose = () => {
    if (submitting) {
      return;
    }
    resetForm();
    onClose();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    const emailError = validateInviteEmail(email);
    if (emailError) {
      setFieldError(emailError);
      setApiError(null);
      return;
    }

    setFieldError(null);
    setApiError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/admin/team/invitations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          role,
        }),
      });

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !body || typeof body !== "object" || !("inviteUrl" in body)) {
        setApiError(extractApiError(body, "Could not create the invitation."));
        return;
      }

      const result = body as IssuedUserInvite;
      setIssued(result);
      setCopied(false);
      setCopyError(null);
      onInvited(result);
    } catch {
      setApiError("Network error while creating the invitation. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyInviteUrl = async () => {
    if (!issued) {
      return;
    }
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(issued.inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError("Clipboard access was blocked. Select and copy the link manually.");
    }
  };

  const issuedNotice = issued ? formatIssuedInviteNotice(issued, "created") : null;
  const submitLabel = getInviteSubmitLabel(smtpConfigured);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="Invite a user"
      description="They get an email invitation. Without SMTP the link is copied manually."
      footer={
        issued ? (
          <div className="team-dialog-footer-spread">
            <Button variant="secondary" onClick={resetForm}>
              Invite another
            </Button>
            <Button
              variant={issued.emailed ? "primary" : "secondary"}
              onClick={handleClose}
            >
              Done
            </Button>
          </div>
        ) : (
          <div className="team-dialog-footer-spread">
            <Button variant="ghost" onClick={handleClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="invite-user-form"
              variant="primary"
              loading={submitting}
              disabled={submitting}
              iconRight={<SendIcon />}
            >
              {submitLabel}
            </Button>
          </div>
        )
      }
    >
      {issued && issuedNotice ? (
        <div className="team-dialog-form">
          <Alert tone={issuedNotice.tone} title={issuedNotice.title}>
            <p style={{ margin: 0 }}>{issuedNotice.message}</p>
            <div className="team-issued-box">
              <div className="team-invite-link-row">
                <Input
                  aria-label="Invitation link"
                  value={issued.inviteUrl}
                  readOnly
                  className="team-invite-link-input"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  variant={issuedNotice.requiresManualShare ? "primary" : "secondary"}
                  size="md"
                  onClick={() => void handleCopyInviteUrl()}
                >
                  {copied ? "Copied" : "Copy invite link"}
                </Button>
              </div>
              {copyError && (
                <p className="ui-field-error" role="alert" style={{ margin: 0 }}>
                  <span>{copyError}</span>
                </p>
              )}
            </div>
          </Alert>

          <div className="team-invite-note">
            <MailIcon />
            <p>
              Invited <strong>{issued.invitation.email}</strong> as{" "}
              <strong>{issued.invitation.role === "admin" ? "Admin" : "Member"}</strong>.
              This link expires after 7 days and can only be accepted once.
            </p>
          </div>
        </div>
      ) : (
        <form
          id="invite-user-form"
          className="team-dialog-form"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          {apiError && (
            <Alert tone="danger" title="Could not create invitation">
              {apiError}
            </Alert>
          )}

          <Field
            htmlFor="invite-user-email"
            label="Email"
            optionalLabel="Required"
            error={fieldError ?? undefined}
          >
            <Input
              id="invite-user-email"
              type="email"
              autoComplete="email"
              placeholder="name@studio.com"
              value={email}
              invalid={fieldError !== null}
              disabled={submitting}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldError) {
                  setFieldError(null);
                }
              }}
              required
            />
          </Field>

          <fieldset className="team-role-fieldset" disabled={submitting}>
            <legend className="team-role-legend">Role</legend>
            <div className="team-role-cards">
              {USER_ROLE_OPTIONS.map((option) => {
                const isSelected = role === option.value;
                return (
                  <label
                    key={option.value}
                    htmlFor={`invite-role-${option.value}`}
                    className={`team-role-card ${isSelected ? "is-selected" : ""}`.trim()}
                  >
                    <input
                      id={`invite-role-${option.value}`}
                      type="radio"
                      name="invite-role"
                      value={option.value}
                      checked={isSelected}
                      onChange={() => setRole(option.value)}
                      className="team-role-card-input"
                    />
                    <span className="team-role-card-head">
                      <span className="team-role-card-title">{option.label}</span>
                      <span className="team-role-card-indicator" aria-hidden="true" />
                    </span>
                    <span className="team-role-card-desc">{option.description}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="team-invite-note">
            <MailIcon />
            <p>
              Invitations expire after 7 days. Sending is rate-limited to 3 attempts per
              email every 10 minutes.
              {!smtpConfigured &&
                " SMTP is not configured, so you will receive a copyable invite link."}
            </p>
          </div>
        </form>
      )}
    </Dialog>
  );
}
