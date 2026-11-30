import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { count } from "drizzle-orm";
import { redirect } from "next/navigation";

import { getDb } from "@/server/db/client";
import { users } from "@/server/db/schema";

import { SetupForm } from "./setup-form";

export const metadata: Metadata = {
  title: "Set up — Potokuadrat",
};

export const instant = false;

const SETUP_BULLETS = [
  "Reads Drive through a service account",
  "Thumbnails cached on this server",
  "Clients get a link, never a Drive URL",
] as const;

export default async function SetupPage() {
  // Setup depends on the current user count, so it is always request-time.
  await connection();

  const [row] = await getDb().select({ value: count() }).from(users);
  if (Number(row?.value ?? 0) > 0) {
    redirect("/login");
  }

  return (
    <div className="setup-split">
      <aside className="setup-brand-panel" aria-label="About Potokuadrat">
        <div className="setup-brand-main">
          <Link href="/" className="setup-brand-mark" aria-label="Potokuadrat home">
            <span className="setup-logo-square" aria-hidden="true">
              P
            </span>
            <span className="setup-brand-wordmark">POTOKUADRAT</span>
          </Link>

          <p className="setup-brand-headline">Your Drive, dressed as a folio.</p>
          <p className="setup-brand-sub">
            One installation, one organization, no external service.
          </p>

          <ul className="setup-brand-bullets">
            {SETUP_BULLETS.map((bullet) => (
              <li key={bullet} className="setup-brand-bullet">
                <span className="setup-bullet-dot" aria-hidden="true" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="setup-brand-foot">Self-hosted · AGPL-3.0</p>
      </aside>

      <section className="setup-form-panel" aria-labelledby="setup-heading">
        <div className="setup-form-wrap">
          <p className="setup-eyebrow">FIRST RUN</p>
          <h1 id="setup-heading" className="setup-heading">
            Set up the installation
          </h1>
          <p className="setup-lede">
            Creates the organization and its first admin. Runs once.
          </p>

          <SetupForm />

          <p className="setup-signin-note">
            Already set up? <Link href="/login">Sign in</Link>.
          </p>
        </div>
      </section>
    </div>
  );
}
