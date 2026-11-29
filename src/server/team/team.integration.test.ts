import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { albums, invitations, sessions, users } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;

const headerState: { headers: Headers } = { headers: new Headers() };

vi.mock("next/headers", () => ({
  headers: async () => headerState.headers,
}));

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type AuthInstance = ReturnType<(typeof import("@/server/auth/auth"))["createAuth"]>;
type TeamRoute = typeof import("@/app/api/admin/team/route");
type InviteCreateRoute = typeof import("@/app/api/admin/team/invitations/route");
type InviteDeleteRoute = typeof import("@/app/api/admin/team/invitations/[id]/route");
type InviteResendRoute = typeof import("@/app/api/admin/team/invitations/[id]/resend/route");
type UserRoleRoute = typeof import("@/app/api/admin/team/users/[id]/role/route");
type UserPasswordRoute = typeof import("@/app/api/admin/team/users/[id]/reset-password/route");
type UserDisableRoute = typeof import("@/app/api/admin/team/users/[id]/route");
type AcceptRoute = typeof import("@/app/api/invitations/accept/route");
type SessionModule = typeof import("@/server/auth/session");
type AlbumService = ReturnType<(typeof import("@/server/albums/runtime"))["getAlbumService"]>;
type ShareAdminService = ReturnType<(typeof import("@/server/shares/runtime"))["getShareAdminService"]>;

let db: DbInstance;
let auth: AuthInstance;
let closeDb: () => Promise<void>;
let teamRoute: TeamRoute;
let inviteCreateRoute: InviteCreateRoute;
let inviteDeleteRoute: InviteDeleteRoute;
let inviteResendRoute: InviteResendRoute;
let userRoleRoute: UserRoleRoute;
let userPasswordRoute: UserPasswordRoute;
let userDisableRoute: UserDisableRoute;
let acceptRoute: AcceptRoute;
let sessionModule: SessionModule;
let albumService: AlbumService;
let shareAdminService: ShareAdminService;

const ADMIN_EMAIL = "primary-admin@example.com";
const ADMIN_PASSWORD = "primary admin password 123";
let adminId = "";
let adminCookie = "";
let ipCounter = 1;

function nextIp(): string {
  ipCounter += 1;
  return `198.51.101.${ipCounter}`;
}

function context<T extends Record<string, string>>(params: T): { params: Promise<T> } {
  return { params: Promise.resolve(params) };
}

function jsonRequest(url: string, body: unknown, method = "POST"): Request {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function asCookie(cookie: string): void {
  headerState.headers = new Headers({ cookie });
}

function asAnonymous(): void {
  headerState.headers = new Headers();
}

async function signInCookie(email: string, password: string): Promise<string> {
  const response = await auth.api.signInEmail({
    body: { email, password },
    headers: new Headers({
      origin: "http://localhost:3000",
      "x-forwarded-for": nextIp(),
    }),
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const cookie = (response.headers.getSetCookie?.()[0] ?? "").split(";")[0];
  expect(cookie).not.toBe("");
  return cookie;
}

async function resetDatabase(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE organizations, invitations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

async function seedPrimaryAdmin(): Promise<void> {
  await db.execute(sql`INSERT INTO organizations (name, strip_metadata) VALUES ('Atelier', true)`);

  const created = await auth.api.signUpEmail({
    body: { name: "Primary Admin", email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    headers: new Headers({
      origin: "http://localhost:3000",
      "x-forwarded-for": nextIp(),
    }),
  });
  adminId = created.user.id;
  await db.update(users).set({ role: "admin" }).where(eq(users.id, adminId));

  adminCookie = await signInCookie(ADMIN_EMAIL, ADMIN_PASSWORD);
}

describe.skipIf(!databaseUrl)("multi-user RBAC, invitations, and role management", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(48, "x");
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    delete process.env.SMTP_HOST;

    const dbModule = await import("@/server/db/client");
    const authModule = await import("@/server/auth/auth");
    db = dbModule.getDb();
    closeDb = dbModule.closeDb;
    auth = authModule.getAuth();

    teamRoute = await import("@/app/api/admin/team/route");
    inviteCreateRoute = await import("@/app/api/admin/team/invitations/route");
    inviteDeleteRoute = await import("@/app/api/admin/team/invitations/[id]/route");
    inviteResendRoute = await import("@/app/api/admin/team/invitations/[id]/resend/route");
    userRoleRoute = await import("@/app/api/admin/team/users/[id]/role/route");
    userPasswordRoute = await import("@/app/api/admin/team/users/[id]/reset-password/route");
    userDisableRoute = await import("@/app/api/admin/team/users/[id]/route");
    acceptRoute = await import("@/app/api/invitations/accept/route");
    sessionModule = await import("@/server/auth/session");
    albumService = (await import("@/server/albums/runtime")).getAlbumService();
    shareAdminService = (await import("@/server/shares/runtime")).getShareAdminService();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedPrimaryAdmin();
    asAnonymous();
  });

  afterAll(async () => {
    await resetDatabase();
    await closeDb();
  });

  it("invites a member, activates via /api/invitations/accept, signs in, and enforces RBAC boundaries", async () => {
    // Unauthenticated gets 401 on team endpoints.
    expect((await teamRoute.GET()).status).toBe(401);

    // Admin invites a new member.
    asCookie(adminCookie);
    const inviteRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "photographer@example.com",
        role: "member",
      }),
    );
    expect(inviteRes.status).toBe(201);
    const issued = await inviteRes.json();
    expect(issued.emailed).toBe(false);
    expect(issued.invitation).toMatchObject({
      email: "photographer@example.com",
      role: "member",
      invitedByEmail: ADMIN_EMAIL,
    });
    expect(issued.inviteUrl).toMatch(/^http:\/\/localhost:3000\/invite\?token=/);

    const token = new URL(issued.inviteUrl).searchParams.get("token")!;
    expect(token.length).toBeGreaterThanOrEqual(32);

    // Raw token is never stored in DB or exposed by overview.
    const [storedInvite] = await db
      .select({ tokenHash: invitations.tokenHash })
      .from(invitations)
      .where(eq(invitations.id, issued.invitation.id));
    expect(storedInvite.tokenHash).not.toBe(token);
    expect(storedInvite.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    const overviewRes = await teamRoute.GET();
    expect(overviewRes.status).toBe(200);
    const overview = await overviewRes.json();
    expect(overview.invitations).toHaveLength(1);
    expect(JSON.stringify(overview)).not.toContain(token);
    expect(JSON.stringify(overview)).not.toContain(storedInvite.tokenHash);

    // Preview invitation via GET /api/invitations/accept.
    asAnonymous();
    const previewRes = await acceptRoute.GET(
      new Request(`http://localhost:3000/api/invitations/accept?token=${encodeURIComponent(token)}`),
    );
    expect(previewRes.status).toBe(200);
    const preview = await previewRes.json();
    expect(preview).toMatchObject({
      valid: true,
      invitation: {
        email: "photographer@example.com",
        role: "member",
        organizationName: "Atelier",
      },
    });

    // Accept invitation via POST /api/invitations/accept.
    const memberPassword = "member secret password 123";
    const acceptRes = await acceptRoute.POST(
      jsonRequest("http://localhost:3000/api/invitations/accept", {
        token,
        name: "Studio Member",
        password: memberPassword,
      }),
    );
    expect(acceptRes.status).toBe(201);
    const accepted = await acceptRes.json();
    expect(accepted.user).toMatchObject({
      name: "Studio Member",
      email: "photographer@example.com",
      role: "member",
    });
    const memberId = accepted.user.id as string;

    // Reusing the same token fails with 410.
    const reuseRes = await acceptRoute.POST(
      jsonRequest("http://localhost:3000/api/invitations/accept", {
        token,
        name: "Another Name",
        password: memberPassword,
      }),
    );
    expect(reuseRes.status).toBe(410);

    // Inviting an already active user email returns 409.
    asCookie(adminCookie);
    const dupRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "photographer@example.com",
        role: "member",
      }),
    );
    expect(dupRes.status).toBe(409);

    // The newly activated member can sign in via Better Auth.
    const memberCookie = await signInCookie("photographer@example.com", memberPassword);
    asCookie(memberCookie);

    // Member is allowed by requireUser(), redirected to /admin by requireAdmin().
    const userSession = await sessionModule.requireUser();
    expect(userSession.user).toMatchObject({ id: memberId, role: "member" });
    await expect(sessionModule.requireAdmin()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/admin;307;",
    });

    // Member gets 403 on all /api/admin/team/** endpoints.
    expect((await teamRoute.GET()).status).toBe(403);
    expect(
      (
        await inviteCreateRoute.POST(
          jsonRequest("http://localhost:3000/api/admin/team/invitations", {
            email: "blocked@example.com",
            role: "member",
          }),
        )
      ).status,
    ).toBe(403);

    // Role-scoped album & share ownership: admin sees all, member sees only own.
    const adminAlbumId = "00000000-0000-4000-8000-000000000101";
    const memberAlbumId = "00000000-0000-4000-8000-000000000102";
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES
        (${adminAlbumId}, 'admin-album', 'Admin Album', 'ready', ${adminId}),
        (${memberAlbumId}, 'member-album', 'Member Album', 'ready', ${memberId})`,
    );

    const adminActor = { userId: adminId, role: "admin" as const };
    const memberActor = { userId: memberId, role: "member" as const };

    expect((await albumService.list(memberActor)).map((a) => a.id)).toEqual([memberAlbumId]);
    expect(await albumService.detail(memberActor, adminAlbumId)).toBeNull();
    expect(await albumService.detail(memberActor, memberAlbumId)).not.toBeNull();

    expect((await albumService.list(adminActor)).map((a) => a.id).sort()).toEqual(
      [adminAlbumId, memberAlbumId].sort(),
    );
    expect(await albumService.detail(adminActor, memberAlbumId)).not.toBeNull();

    const adminShare = await shareAdminService.create(adminActor, adminAlbumId, { mode: "public" });
    const memberShare = await shareAdminService.create(memberActor, memberAlbumId, { mode: "public" });

    // Member cannot see admin's share or create shares on admin's album.
    expect((await shareAdminService.listAll(memberActor)).total).toBe(1);
    expect(await shareAdminService.detail(memberActor, adminShare.share.id)).toBeNull();
    await expect(
      shareAdminService.create(memberActor, adminAlbumId, { mode: "public" }),
    ).rejects.toThrow();

    // Admin sees and manages both shares across owners.
    expect((await shareAdminService.listAll(adminActor)).total).toBe(2);
    expect(await shareAdminService.detail(adminActor, memberShare.share.id)).not.toBeNull();
    const adminUpdatedMemberShare = await shareAdminService.update(
      adminActor,
      memberShare.share.id,
      { allowDownload: false },
    );
    expect(adminUpdatedMemberShare.allowDownload).toBe(false);
  });

  it("rotates tokens on resend, cancels pending invites, rejects expired tokens, and rate-limits per email", async () => {
    asCookie(adminCookie);

    const firstRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "resend-target@example.com",
        role: "member",
      }),
    );
    expect(firstRes.status).toBe(201);
    const first = await firstRes.json();
    const firstToken = new URL(first.inviteUrl).searchParams.get("token")!;

    // Resend rotates token -> old token becomes invalid (404), new token is valid.
    const resendRes = await inviteResendRoute.POST(
      new Request(`http://localhost:3000/api/admin/team/invitations/${first.invitation.id}/resend`, {
        method: "POST",
      }),
      context({ id: first.invitation.id }),
    );
    expect(resendRes.status).toBe(200);
    const resent = await resendRes.json();
    const secondToken = new URL(resent.inviteUrl).searchParams.get("token")!;
    expect(secondToken).not.toBe(firstToken);

    const oldPreview = await acceptRoute.GET(
      new Request(
        `http://localhost:3000/api/invitations/accept?token=${encodeURIComponent(firstToken)}`,
      ),
    );
    expect(oldPreview.status).toBe(404);

    // 3rd call hits the per-email limit (3 total in 10 min window), 4th returns 429.
    const thirdRes = await inviteResendRoute.POST(
      new Request(`http://localhost:3000/api/admin/team/invitations/${first.invitation.id}/resend`, {
        method: "POST",
      }),
      context({ id: first.invitation.id }),
    );
    expect(thirdRes.status).toBe(200);

    const limitedRes = await inviteResendRoute.POST(
      new Request(`http://localhost:3000/api/admin/team/invitations/${first.invitation.id}/resend`, {
        method: "POST",
      }),
      context({ id: first.invitation.id }),
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBeTruthy();

    // Cancel deletes the pending invite.
    const deleteRes = await inviteDeleteRoute.DELETE(
      new Request(`http://localhost:3000/api/admin/team/invitations/${first.invitation.id}`, {
        method: "DELETE",
      }),
      context({ id: first.invitation.id }),
    );
    expect(deleteRes.status).toBe(200);

    const overviewAfterCancel = await (await teamRoute.GET()).json();
    expect(overviewAfterCancel.invitations).toEqual([]);

    // Expired invitation returns 410 and is excluded from pending list.
    const expInviteRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "expired-target@example.com",
        role: "member",
      }),
    );
    const expInvite = await expInviteRes.json();
    const expToken = new URL(expInvite.inviteUrl).searchParams.get("token")!;
    await db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(invitations.id, expInvite.invitation.id));

    const expOverview = await (await teamRoute.GET()).json();
    expect(expOverview.invitations).toEqual([]);

    const expAccept = await acceptRoute.POST(
      jsonRequest("http://localhost:3000/api/invitations/accept", {
        token: expToken,
        name: "Too Late",
        password: "valid password 1234",
      }),
    );
    expect(expAccept.status).toBe(410);
  });

  it("enforces last-admin guard, resets passwords with session invalidation, and disables users while preserving albums", async () => {
    asCookie(adminCookie);

    // Last active admin cannot be demoted or disabled.
    const demoteLastRes = await userRoleRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${adminId}/role`,
        { role: "member" },
        "PATCH",
      ),
      context({ id: adminId }),
    );
    expect(demoteLastRes.status).toBe(409);

    const disableLastRes = await userDisableRoute.DELETE(
      new Request(`http://localhost:3000/api/admin/team/users/${adminId}`, { method: "DELETE" }),
      context({ id: adminId }),
    );
    expect(disableLastRes.status).toBe(409);

    // Invite + activate a second user as member.
    const inviteRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "second@example.com",
        role: "member",
      }),
    );
    const invite = await inviteRes.json();
    const token = new URL(invite.inviteUrl).searchParams.get("token")!;

    const acceptRes = await acceptRoute.POST(
      jsonRequest("http://localhost:3000/api/invitations/accept", {
        token,
        name: "Second User",
        password: "initial password 1234",
      }),
    );
    const secondUserId = (await acceptRes.json()).user.id as string;

    // Second user owns an album and signs in.
    const secondAlbumId = "00000000-0000-4000-8000-000000000202";
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES (${secondAlbumId}, 'second-album', 'Second Album', 'ready', ${secondUserId})`,
    );
    const oldMemberCookie = await signInCookie("second@example.com", "initial password 1234");

    // Promote second user to admin -> now primary admin CAN be demoted, and then re-promoted.
    asCookie(adminCookie);
    const promoteRes = await userRoleRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${secondUserId}/role`,
        { role: "admin" },
        "PATCH",
      ),
      context({ id: secondUserId }),
    );
    expect(promoteRes.status).toBe(200);
    expect((await promoteRes.json()).member.role).toBe("admin");

    const demotePrimaryRes = await userRoleRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${adminId}/role`,
        { role: "member" },
        "PATCH",
      ),
      context({ id: adminId }),
    );
    expect(demotePrimaryRes.status).toBe(200);

    // Second user is now the sole admin: use second user's session to re-promote primary admin.
    asCookie(oldMemberCookie);
    const rePromoteRes = await userRoleRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${adminId}/role`,
        { role: "admin" },
        "PATCH",
      ),
      context({ id: adminId }),
    );
    expect(rePromoteRes.status).toBe(200);

    // Reset second user's password -> invalidates old session and enforces new password.
    asCookie(adminCookie);
    const resetRes = await userPasswordRoute.POST(
      jsonRequest(`http://localhost:3000/api/admin/team/users/${secondUserId}/reset-password`, {
        newPassword: "brand new password 999",
      }),
      context({ id: secondUserId }),
    );
    expect(resetRes.status).toBe(200);

    const remainingSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, secondUserId));
    expect(remainingSessions).toEqual([]);

    // Old cookie is now invalid.
    asCookie(oldMemberCookie);
    expect(await sessionModule.getSession()).toBeNull();

    // Old password rejected; new password accepted.
    await expect(
      auth.api.signInEmail({
        body: { email: "second@example.com", password: "initial password 1234" },
        headers: new Headers({ origin: "http://localhost:3000", "x-forwarded-for": nextIp() }),
      }),
    ).rejects.toThrow();

    const newMemberCookie = await signInCookie("second@example.com", "brand new password 999");

    // Disable second user -> clears sessions, blocks sign-in, preserves their album!
    asCookie(adminCookie);
    const disableRes = await userDisableRoute.DELETE(
      new Request(`http://localhost:3000/api/admin/team/users/${secondUserId}`, {
        method: "DELETE",
      }),
      context({ id: secondUserId }),
    );
    expect(disableRes.status).toBe(200);
    expect((await disableRes.json()).member.status).toBe("disabled");

    // Existing session cookie is immediately invalid.
    asCookie(newMemberCookie);
    expect(await sessionModule.getSession()).toBeNull();

    // Disabled user cannot sign back in.
    await expect(
      auth.api.signInEmail({
        body: { email: "second@example.com", password: "brand new password 999" },
        headers: new Headers({ origin: "http://localhost:3000", "x-forwarded-for": nextIp() }),
      }),
    ).rejects.toThrow();

    // Album owned by disabled user remains intact and still accessible to admin!
    const [preservedAlbum] = await db
      .select({ id: albums.id, ownerUserId: albums.ownerUserId })
      .from(albums)
      .where(eq(albums.id, secondAlbumId));
    expect(preservedAlbum).toEqual({ id: secondAlbumId, ownerUserId: secondUserId });

    // Primary admin is again the last active admin -> cannot be disabled.
    asCookie(adminCookie);
    const disableLastAgain = await userDisableRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${adminId}`,
        { status: "disabled" },
        "PATCH",
      ),
      context({ id: adminId }),
    );
    expect(disableLastAgain.status).toBe(409);
  });
});
