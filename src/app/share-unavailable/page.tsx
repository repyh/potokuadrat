import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Unavailable — Potokuadrat",
};

/**
 * Static 404 target rewritten to by `src/proxy.ts` when a `/s/[slug]` share is
 * unknown, revoked, or belongs to a failed album. Calling `notFound()` during
 * prerender ensures a real HTTP 404 status even with Cache Components / PPR.
 */
export default function ShareUnavailablePage() {
  notFound();
}
