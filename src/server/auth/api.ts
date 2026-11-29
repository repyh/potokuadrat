import "server-only";

import { getSession, type AppSession } from "./session";

export async function getAuthenticatedSession(): Promise<AppSession | null> {
  return getSession();
}

export async function getAdminSession(): Promise<AppSession | null> {
  const session = await getSession();
  return session?.user.role === "admin" ? session : null;
}

export function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export type ApiAuthResult =
  | { ok: true; session: AppSession }
  | { ok: false; response: Response };

/** Allows both active `"admin"` and `"member"` accounts; returns 401 when unauthenticated. */
export async function requireApiUser(): Promise<ApiAuthResult> {
  const session = await getAuthenticatedSession();
  if (!session) {
    return { ok: false, response: jsonError(401, "Unauthorized.") };
  }
  return { ok: true, session };
}

/** Requires an active `"admin"` account; returns 401 when unauthenticated and 403 for `"member"`. */
export async function requireApiAdmin(): Promise<ApiAuthResult> {
  const session = await getAuthenticatedSession();
  if (!session) {
    return { ok: false, response: jsonError(401, "Unauthorized.") };
  }
  if (session.user.role !== "admin") {
    return { ok: false, response: jsonError(403, "Forbidden.") };
  }
  return { ok: true, session };
}
