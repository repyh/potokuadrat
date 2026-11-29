import { createHash, randomBytes } from "node:crypto";

/** Team invitation tokens expire after 7 days. */
export const INVITE_TOKEN_TTL_DAYS = 7;

export function createInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

/** Only this SHA-256 hex digest is ever persisted in Postgres. */
export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function inviteTokenExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Copyable invitation URL returned once at creation/resend. */
export function buildInviteUrl(baseUrl: string, token: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return `${trimmed}/invite?token=${encodeURIComponent(token)}`;
}
