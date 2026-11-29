import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { Alert } from "@/components/ui";
import { getSession } from "@/server/auth/session";
import { getOrganizationRepository } from "@/server/organizations/runtime";
import { TeamInvitationError } from "@/server/team/service";
import { getTeamService } from "@/server/team/runtime";

import { InviteForm } from "./invite-form";

export const metadata: Metadata = {
  title: "Accept invitation — Potokuadrat",
};

export const instant = false;

type PageProps = {
  searchParams: Promise<{ token?: string | string[] }>;
};

export default async function InvitePage({ searchParams }: PageProps) {
  await connection();

  const [session, resolvedSearch, org] = await Promise.all([
    getSession(),
    searchParams,
    getOrganizationRepository().get().catch(() => null),
  ]);

  if (session) {
    redirect("/admin");
  }

  const rawToken = Array.isArray(resolvedSearch.token)
    ? resolvedSearch.token[0]
    : resolvedSearch.token;
  const token = rawToken?.trim() ?? "";
  const orgName = org?.title?.trim() || org?.name?.trim() || "Potokuadrat";

  if (!token) {
    return (
      <section className="auth-panel" aria-labelledby="invite-heading">
        <p className="hero-eyebrow">Team invitation</p>
        <h1 id="invite-heading">Invalid invitation link</h1>
        <Alert tone="danger" title="Missing token">
          This invitation link is incomplete. Ask an administrator to send a fresh invite.
        </Alert>
        <p className="auth-note">
          Already have an account? <Link href="/login">Sign in</Link>.
        </p>
      </section>
    );
  }

  let preview: { email: string; role: string; expiresAt: string } | null = null;
  let errorMessage: string | null = null;
  try {
    preview = await getTeamService().previewInvitation(token);
  } catch (error) {
    if (error instanceof TeamInvitationError) {
      errorMessage = error.message;
    } else {
      errorMessage = "Could not verify this invitation. Ask an administrator for a new link.";
    }
  }

  if (!preview) {
    return (
      <section className="auth-panel" aria-labelledby="invite-heading">
        <p className="hero-eyebrow">Team invitation</p>
        <h1 id="invite-heading">Invitation unavailable</h1>
        <Alert tone="danger" title="Cannot accept invitation">
          {errorMessage}
        </Alert>
        <p className="auth-note">
          Already have an account? <Link href="/login">Sign in</Link>.
        </p>
      </section>
    );
  }

  return (
    <section className="auth-panel" aria-labelledby="invite-heading">
      <p className="hero-eyebrow">Team invitation</p>
      <h1 id="invite-heading">Join {orgName}</h1>
      <p className="auth-lede">
        Set your name and password to join as a <strong>{preview.role}</strong>.
      </p>

      <InviteForm token={token} email={preview.email} />

      <p className="auth-note">
        Already have an account? <Link href="/login">Sign in</Link>.
      </p>
    </section>
  );
}
