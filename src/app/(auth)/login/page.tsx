import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { count } from "drizzle-orm";

import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { users } from "@/server/db/schema";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in — Potokuadrat",
};

export const instant = false;

type PageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: PageProps) {
  await connection();

  const [session, [userCountRow], resolvedSearch] = await Promise.all([
    getSession(),
    getDb().select({ value: count() }).from(users),
    searchParams,
  ]);

  if (session) {
    redirect("/admin");
  }

  const hasUsers = Number(userCountRow?.value ?? 0) > 0;
  const redirectTo =
    typeof resolvedSearch.next === "string" ? resolvedSearch.next : undefined;

  return (
    <div className="login-wrap">
      <section className="login-card" aria-labelledby="login-heading">
        <Link href="/" className="login-logo" aria-label="Potokuadrat home">
          P
        </Link>

        <h1 id="login-heading" className="login-heading">
          Sign in
        </h1>
        <p className="login-subtitle">Potokuadrat · organizer access</p>

        <LoginForm redirectTo={redirectTo} />

        <p className="login-forgot">Forgot password? Ask another admin to reset it.</p>

        {!hasUsers && (
          <p className="login-setup-note">
            First run? <Link href="/setup">Set up the admin account</Link>.
          </p>
        )}
      </section>

      <p className="login-footer-note">No external accounts. Users are invited by an admin.</p>
    </div>
  );
}
