import type { Metadata } from "next";
import { connection } from "next/server";
import { count } from "drizzle-orm";
import { redirect } from "next/navigation";

import { getDb } from "@/server/db/client";
import { users } from "@/server/db/schema";

import { SetupWorkspace } from "./setup-workspace";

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

  return <SetupWorkspace bullets={SETUP_BULLETS} />;
}
