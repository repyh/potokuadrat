import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuditLogPage } from "@/contracts/audit";
import { accounts, albums, auditEvents, shares, users } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;

const headerState: { headers: Headers } = { headers: new Headers() };

vi.mock("next/headers", () => ({
  headers: async () => headerState.headers,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type AuthInstance = ReturnType<(typeof import("@/server/auth/auth"))["createAuth"]>;
type AuditRoute = typeof import("@/app/api/admin/audit/route");
type AuditExportRoute = typeof import("@/app/api/admin/audit/export/route");
type SettingsActions = typeof import("@/app/admin/settings/actions");
type ShareActions = typeof import("@/app/admin/shares/actions");
type InviteCreateRoute = typeof import("@/app/api/admin/team/invitations/route");
type InviteDeleteRoute = typeof import("@/app/api/admin/team/invitations/[id]/route");
type InviteResendRoute = typeof import("@/app/api/admin/team/invitations/[id]/resend/route");
type UserRoleRoute = typeof import("@/app/api/admin/team/users/[id]/role/route");
type UserPasswordRoute = typeof import("@/app/api/admin/team/users/[id]/reset-password/route");
type UserDisableRoute = typeof import("@/app/api/admin/team/users/[id]/route");
type AcceptRoute = typeof import("@/app/api/invitations/accept/route");
type AuditRepository = ReturnType<(typeof import("@/server/audit/runtime"))["getAuditRepository"]>;
type AnalyticsCleanupRepository = ReturnType<
  (typeof import("@/server/analytics/runtime"))["getAnalyticsCleanupRepository"]
>;
type RunCleanupFn = (typeof import("@/server/jobs/cleanup"))["runCleanup"];

let db: DbInstance;
let auth: AuthInstance;
let closeDb: () => Promise<void>;
let auditRoute: AuditRoute;
let auditExportRoute: AuditExportRoute;
let settingsActions: SettingsActions;
let shareActions: ShareActions;
let inviteCreateRoute: InviteCreateRoute;
let inviteDeleteRoute: InviteDeleteRoute;
let inviteResendRoute: InviteResendRoute;
let userRoleRoute: UserRoleRoute;
let userPasswordRoute: UserPasswordRoute;
let userDisableRoute: UserDisableRoute;
let acceptRoute: AcceptRoute;
let auditRepository: AuditRepository;
let analyticsCleanupRepository: AnalyticsCleanupRepository;
let runCleanup: RunCleanupFn;

const ADMIN_EMAIL = "audit-admin@example.com";
const ADMIN_PASSWORD = "audit admin password 123";
const MEMBER_EMAIL = "audit-member@example.com";
const MEMBER_PASSWORD = "audit member password 123";

let adminId = "";
let adminCookie = "";
let memberCookie = "";
let ipCounter = 1;

function nextIp(): string {
  ipCounter += 1;
  return `198.51.102.${ipCounter}`;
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
    sql`TRUNCATE TABLE audit_events, organizations, albums, shares, invitations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

async function seedUsersAndOrg(): Promise<void> {
  await db.execute(sql`INSERT INTO organizations (name, strip_metadata) VALUES ('Atelier', true)`);

  const adminCreated = await auth.api.signUpEmail({
    body: { name: "Audit Admin", email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    headers: new Headers({ origin: "http://localhost:3000", "x-forwarded-for": nextIp() }),
  });
  adminId = adminCreated.user.id;
  await db.update(users).set({ role: "admin" }).where(eq(users.id, adminId));
  adminCookie = await signInCookie(ADMIN_EMAIL, ADMIN_PASSWORD);

  const memberId = "audit-member-user";
  const memberPasswordHash = await hashPassword(MEMBER_PASSWORD);
  await db.insert(users).values({
    id: memberId,
    name: "Audit Member",
    email: MEMBER_EMAIL,
    emailVerified: true,
    role: "member",
  });
  await db.insert(accounts).values({
    id: "audit-member-account",
    accountId: memberId,
    providerId: "credential",
    userId: memberId,
    password: memberPasswordHash,
  });
  memberCookie = await signInCookie(MEMBER_EMAIL, MEMBER_PASSWORD);
}

describe.skipIf(!databaseUrl)("audit log writers, queries, CSV export, and retention", () => {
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

    auditRoute = await import("@/app/api/admin/audit/route");
    auditExportRoute = await import("@/app/api/admin/audit/export/route");
    settingsActions = await import("@/app/admin/settings/actions");
    shareActions = await import("@/app/admin/shares/actions");
    inviteCreateRoute = await import("@/app/api/admin/team/invitations/route");
    inviteDeleteRoute = await import("@/app/api/admin/team/invitations/[id]/route");
    inviteResendRoute = await import("@/app/api/admin/team/invitations/[id]/resend/route");
    userRoleRoute = await import("@/app/api/admin/team/users/[id]/role/route");
    userPasswordRoute = await import("@/app/api/admin/team/users/[id]/reset-password/route");
    userDisableRoute = await import("@/app/api/admin/team/users/[id]/route");
    acceptRoute = await import("@/app/api/invitations/accept/route");
    auditRepository = (await import("@/server/audit/runtime")).getAuditRepository();
    analyticsCleanupRepository = (
      await import("@/server/analytics/runtime")
    ).getAnalyticsCleanupRepository();
    runCleanup = (await import("@/server/jobs/cleanup")).runCleanup;
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedUsersAndOrg();
    asAnonymous();
  });

  afterAll(async () => {
    await resetDatabase();
    await closeDb();
  });

  it("enforces admin-only auth and parameter validation on audit query and export routes", async () => {
    // Unauthenticated -> 401
    expect((await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit"))).status).toBe(
      401,
    );
    expect(
      (await auditExportRoute.GET(new Request("http://localhost:3000/api/admin/audit/export")))
        .status,
    ).toBe(401);

    // Member -> 403
    asCookie(memberCookie);
    expect((await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit"))).status).toBe(
      403,
    );
    expect(
      (await auditExportRoute.GET(new Request("http://localhost:3000/api/admin/audit/export")))
        .status,
    ).toBe(403);

    // Admin -> 200 with cache-control: no-store
    asCookie(adminCookie);
    const okRes = await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit"));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    expect(await okRes.json()).toEqual({ events: [], total: 0, page: 1, limit: 25 });

    // Invalid query params -> 400
    expect(
      (await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?category=bad")))
        .status,
    ).toBe(400);
    expect(
      (await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?range=365d")))
        .status,
    ).toBe(400);
    expect(
      (await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?page=0"))).status,
    ).toBe(400);
    expect(
      (
        await auditExportRoute.GET(
          new Request("http://localhost:3000/api/admin/audit/export?category=bad"),
        )
      ).status,
    ).toBe(400);
  });

  it("writes structured privacy and share_access audit events for org settings and share lifecycle", async () => {
    asCookie(adminCookie);

    const [album] = await db
      .insert(albums)
      .values({ slug: "autumn-wedding", title: "Autumn Wedding", ownerUserId: adminId })
      .returning({ id: albums.id });

    // Create 3 shares:
    // 1) inheriting org stripMetadata (null) -> active
    // 2) inheriting org stripMetadata (null) -> will be revoked before org toggle
    // 3) explicit override stripMetadata: false -> active
    const s1 = await shareActions.createShareAction(album.id, {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["original", "web"],
    });
    expect(s1.ok).toBe(true);
    if (!s1.ok) throw new Error("s1 failed");

    const s2 = await shareActions.createShareAction(album.id, {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["web"],
    });
    expect(s2.ok).toBe(true);
    if (!s2.ok) throw new Error("s2 failed");

    const s3 = await shareActions.createShareAction(album.id, {
      mode: "password",
      password: "gallery-password-123",
      stripMetadata: false,
      allowDownload: true,
      allowedQualities: ["original"],
    });
    expect(s3.ok).toBe(true);
    if (!s3.ok) throw new Error("s3 failed");

    // Soft-revoke s2 (and call twice to verify idempotency: only 1 share.revoked event).
    const revoke1 = await shareActions.deleteShareAction(s2.data.share.id);
    expect(revoke1.ok).toBe(true);
    const revoke2 = await shareActions.deleteShareAction(s2.data.share.id);
    expect(revoke2.ok).toBe(true);

    // Update s1: change access mode, qualities, allowDownload, expiry, and stripMetadata override.
    const nextExpiry = "2027-06-01T00:00:00.000Z";
    const updatedS1 = await shareActions.updateShareAction(s1.data.share.id, {
      mode: "magic_link",
      allowDownload: false,
      allowedQualities: ["web"],
      expiresAt: nextExpiry,
      stripMetadata: true,
    });
    expect(updatedS1.ok).toBe(true);

    // Reset s1 stripMetadata back to inherit (null), so now s1 is the ONLY active inheriting share.
    const resetS1 = await shareActions.updateShareAction(s1.data.share.id, {
      stripMetadata: null,
    });
    expect(resetS1.ok).toBe(true);

    // Toggle organization stripMetadata from true -> false.
    // Active inheriting shares = 1 (s1). s2 is revoked; s3 has explicit stripMetadata=false.
    const orgUpdate = await settingsActions.updateOrganizationSettingsAction({
      name: "Atelier",
      stripMetadata: false,
    });
    expect(orgUpdate.ok).toBe(true);

    const privacyRes = await auditRoute.GET(
      new Request("http://localhost:3000/api/admin/audit?category=privacy"),
    );
    expect(privacyRes.status).toBe(200);
    const privacyPage = (await privacyRes.json()) as AuditLogPage;

    const orgToggle = privacyPage.events.find(
      (e) => e.action === "organization.strip_metadata.updated",
    );
    expect(orgToggle).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      category: "privacy",
      targetType: "organization",
      targetLabel: "Atelier",
      scope: "organization",
      beforeValue: "enabled",
      afterValue: "disabled",
      affectedCount: 1,
    });

    const sharePrivacyEvents = privacyPage.events.filter(
      (e) => e.action === "share.strip_metadata.updated",
    );
    expect(sharePrivacyEvents).toHaveLength(3);
    expect(
      sharePrivacyEvents.map((e) => ({
        targetId: e.targetId,
        beforeValue: e.beforeValue,
        afterValue: e.afterValue,
      })),
    ).toEqual(
      expect.arrayContaining([
        { targetId: s3.data.share.id, beforeValue: "inherit", afterValue: "disabled" },
        { targetId: s1.data.share.id, beforeValue: "inherit", afterValue: "enabled" },
        { targetId: s1.data.share.id, beforeValue: "enabled", afterValue: "inherit" },
      ]),
    );

    const accessRes = await auditRoute.GET(
      new Request("http://localhost:3000/api/admin/audit?category=share_access"),
    );
    expect(accessRes.status).toBe(200);
    const accessPage = (await accessRes.json()) as AuditLogPage;

    expect(accessPage.events.filter((e) => e.action === "share.created")).toHaveLength(3);
    expect(accessPage.events.filter((e) => e.action === "share.revoked")).toHaveLength(1);
    expect(accessPage.events.find((e) => e.action === "share.revoked")).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetId: s2.data.share.id,
      targetLabel: s2.data.share.slug,
      beforeValue: "active",
      afterValue: "revoked",
    });

    const accessUpdate = accessPage.events.find((e) => e.action === "share.access.updated");
    expect(accessUpdate).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetId: s1.data.share.id,
      targetLabel: s1.data.share.slug,
    });
    expect(accessUpdate?.beforeValue).toContain("mode=public");
    expect(accessUpdate?.beforeValue).toContain("download=enabled");
    expect(accessUpdate?.beforeValue).toContain("qualities=original+web");
    expect(accessUpdate?.afterValue).toContain("mode=magic_link");
    expect(accessUpdate?.afterValue).toContain("download=disabled");
    expect(accessUpdate?.afterValue).toContain("qualities=web");
    expect(accessUpdate?.afterValue).toContain(`expires=${nextExpiry}`);
  });

  it("writes structured users audit events for invitations, role changes, password reset, and user disable", async () => {
    asCookie(adminCookie);

    // 1. Invite and cancel one invitation
    const inviteCancelRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "temp-invite@example.com",
        role: "member",
      }),
    );
    expect(inviteCancelRes.status).toBe(201);
    const cancelledInvite = (await inviteCancelRes.json()) as {
      invitation: { id: string };
    };
    const deleteInviteRes = await inviteDeleteRoute.DELETE(
      new Request(
        `http://localhost:3000/api/admin/team/invitations/${cancelledInvite.invitation.id}`,
        { method: "DELETE" },
      ),
      context({ id: cancelledInvite.invitation.id }),
    );
    expect(deleteInviteRes.status).toBe(200);

    // 2. Invite, resend, and accept another invitation
    const inviteRes = await inviteCreateRoute.POST(
      jsonRequest("http://localhost:3000/api/admin/team/invitations", {
        email: "new-photographer@example.com",
        role: "member",
      }),
    );
    expect(inviteRes.status).toBe(201);
    const issued = (await inviteRes.json()) as {
      invitation: { id: string };
      inviteUrl: string;
    };

    const resendRes = await inviteResendRoute.POST(
      new Request(
        `http://localhost:3000/api/admin/team/invitations/${issued.invitation.id}/resend`,
        { method: "POST" },
      ),
      context({ id: issued.invitation.id }),
    );
    expect(resendRes.status).toBe(200);
    const resent = (await resendRes.json()) as { inviteUrl: string };
    const token = new URL(resent.inviteUrl).searchParams.get("token");
    expect(token).toBeTruthy();

    asAnonymous();
    const acceptRes = await acceptRoute.POST(
      jsonRequest("http://localhost:3000/api/invitations/accept", {
        token,
        name: "New Photographer",
        password: "super-secret-password-99",
      }),
    );
    expect(acceptRes.status).toBe(201);
    const acceptedBody = (await acceptRes.json()) as { user: { id: string } };
    const newUserId = acceptedBody.user.id;

    // 3. Role change, password reset, and disable user as admin
    asCookie(adminCookie);
    const roleRes = await userRoleRoute.PATCH(
      jsonRequest(
        `http://localhost:3000/api/admin/team/users/${newUserId}/role`,
        { role: "admin" },
        "PATCH",
      ),
      context({ id: newUserId }),
    );
    expect(roleRes.status).toBe(200);

    const secretResetPassword = "reset-secret-password-42";
    const resetRes = await userPasswordRoute.POST(
      jsonRequest(`http://localhost:3000/api/admin/team/users/${newUserId}/reset-password`, {
        newPassword: secretResetPassword,
      }),
      context({ id: newUserId }),
    );
    expect(resetRes.status).toBe(200);

    const disableRes = await userDisableRoute.DELETE(
      new Request(`http://localhost:3000/api/admin/team/users/${newUserId}`, {
        method: "DELETE",
      }),
      context({ id: newUserId }),
    );
    expect(disableRes.status).toBe(200);

    const usersRes = await auditRoute.GET(
      new Request("http://localhost:3000/api/admin/audit?category=users"),
    );
    expect(usersRes.status).toBe(200);
    const usersPage = (await usersRes.json()) as AuditLogPage;

    const byAction = (action: string) => usersPage.events.filter((e) => e.action === action);

    expect(byAction("user.invited")).toHaveLength(2);
    expect(byAction("user.invitation.resent")).toHaveLength(1);
    expect(byAction("user.invitation.cancelled")[0]).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetLabel: "temp-invite@example.com",
      afterValue: "cancelled",
    });
    expect(byAction("user.invitation.accepted")[0]).toMatchObject({
      actorUserId: newUserId,
      actorEmail: "new-photographer@example.com",
      beforeValue: "invited",
      afterValue: "member",
    });
    expect(byAction("user.role.updated")[0]).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetId: newUserId,
      targetLabel: "new-photographer@example.com",
      beforeValue: "member",
      afterValue: "admin",
    });
    expect(byAction("user.password.reset")[0]).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetId: newUserId,
      targetLabel: "new-photographer@example.com",
      afterValue: "password_reset",
    });
    expect(byAction("user.disabled")[0]).toMatchObject({
      actorUserId: adminId,
      actorEmail: ADMIN_EMAIL,
      targetId: newUserId,
      targetLabel: "new-photographer@example.com",
      beforeValue: "active",
      afterValue: "disabled",
    });

    // Verify password reset never persisted the raw password anywhere in audit_events.
    const rawRows = await db.select().from(auditEvents);
    expect(JSON.stringify(rawRows)).not.toContain(secretResetPassword);
  });

  it("filters by category and date range, paginates newest-first, exports formula-safe CSV, and prunes on retention cleanup", async () => {
    asCookie(adminCookie);

    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    await auditRepository.record({
      actor: { userId: adminId, email: ADMIN_EMAIL },
      category: "privacy",
      action: "organization.strip_metadata.updated",
      targetType: "organization",
      targetId: "org-1",
      targetLabel: '=HYPERLINK("http://evil.test","click")',
      scope: "organization",
      beforeValue: "enabled",
      afterValue: "+disabled",
      affectedCount: 2,
      createdAt: new Date(now - 2 * dayMs),
    });

    await auditRepository.record({
      actor: { userId: adminId, email: ADMIN_EMAIL },
      category: "share_access",
      action: "share.created",
      targetType: "share",
      targetId: "share-1",
      targetLabel: "  -formula-slug",
      scope: "share",
      beforeValue: null,
      afterValue: "@SUM(1,2)",
      affectedCount: 1,
      createdAt: new Date(now - 15 * dayMs),
    });

    await auditRepository.record({
      actor: { userId: adminId, email: ADMIN_EMAIL },
      category: "users",
      action: "user.role.updated",
      targetType: "user",
      targetId: "u-1",
      targetLabel: "\tadmin-target@example.com",
      scope: "user",
      beforeValue: "member",
      afterValue: "admin",
      affectedCount: 1,
      createdAt: new Date(now - 60 * dayMs),
    });

    await auditRepository.record({
      actor: { userId: adminId, email: ADMIN_EMAIL },
      category: "privacy",
      action: "organization.strip_metadata.updated",
      targetType: "organization",
      targetId: "org-1",
      targetLabel: "Old Event",
      scope: "organization",
      beforeValue: "disabled",
      afterValue: "enabled",
      affectedCount: 0,
      createdAt: new Date(now - 400 * dayMs),
    });

    // Range filtering: 7d -> 1 event, 30d -> 2 events, 90d -> 3 events, all -> 4 events
    const r7 = (await (
      await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?range=7d"))
    ).json()) as AuditLogPage;
    expect(r7.total).toBe(1);

    const r30 = (await (
      await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?range=30d"))
    ).json()) as AuditLogPage;
    expect(r30.total).toBe(2);

    const r90 = (await (
      await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?range=90d"))
    ).json()) as AuditLogPage;
    expect(r90.total).toBe(3);

    // Pagination newest-first across all 4 events
    const p1 = (await (
      await auditRoute.GET(
        new Request("http://localhost:3000/api/admin/audit?range=all&page=1&limit=2"),
      )
    ).json()) as AuditLogPage;
    const p2 = (await (
      await auditRoute.GET(
        new Request("http://localhost:3000/api/admin/audit?range=all&page=2&limit=2"),
      )
    ).json()) as AuditLogPage;
    expect(p1.total).toBe(4);
    expect(p1.events).toHaveLength(2);
    expect(p2.events).toHaveLength(2);
    expect(new Date(p1.events[0].createdAt).getTime()).toBeGreaterThan(
      new Date(p1.events[1].createdAt).getTime(),
    );
    expect(new Date(p1.events[1].createdAt).getTime()).toBeGreaterThan(
      new Date(p2.events[0].createdAt).getTime(),
    );

    // Category + range combined
    const privacy30 = (await (
      await auditRoute.GET(
        new Request("http://localhost:3000/api/admin/audit?category=privacy&range=30d"),
      )
    ).json()) as AuditLogPage;
    expect(privacy30.total).toBe(1);
    expect(privacy30.events[0].targetLabel).toBe('=HYPERLINK("http://evil.test","click")');

    // CSV export headers + formula-injection neutralization
    const exportRes = await auditExportRoute.GET(
      new Request("http://localhost:3000/api/admin/audit/export?range=90d"),
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(exportRes.headers.get("content-disposition")).toBe(
      'attachment; filename="potokuadrat-audit-log.csv"',
    );
    expect(exportRes.headers.get("cache-control")).toBe("no-store");

    const csv = await exportRes.text();
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(4); // header + 3 events within 90d
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"",""click"")"`);
    expect(csv).toContain("'+disabled");
    expect(csv).toContain("'  -formula-slug");
    expect(csv).toContain("'@SUM(1,2)");
    expect(csv).toContain("'\tadmin-target@example.com");
    expect(csv).not.toContain("Old Event");

    // Retention cleanup prunes only the 400-day-old event (default 12 months), idempotently.
    const firstCleanup = await runCleanup({
      analytics: analyticsCleanupRepository,
      audit: auditRepository,
      enforceCacheLimits: async () => 0,
      retentionMonths: 12,
      now: () => new Date(now),
    });
    expect(firstCleanup.auditEventsDeleted).toBe(1);

    const secondCleanup = await runCleanup({
      analytics: analyticsCleanupRepository,
      audit: auditRepository,
      enforceCacheLimits: async () => 0,
      retentionMonths: 12,
      now: () => new Date(now),
    });
    expect(secondCleanup.auditEventsDeleted).toBe(0);

    const remaining = await db.select({ label: auditEvents.targetLabel }).from(auditEvents);
    expect(remaining.map((r) => r.label)).not.toContain("Old Event");
    expect(remaining).toHaveLength(3);
  });

  it("ignores revoked shares when counting inheriting shares for org strip_metadata toggle", async () => {
    asCookie(adminCookie);
    const [album] = await db
      .insert(albums)
      .values({ slug: "revoked-check", title: "Revoked Check", ownerUserId: adminId })
      .returning({ id: albums.id });

    await db.insert(shares).values([
      { albumId: album.id, slug: "active-inherit-1", stripMetadata: null, revokedAt: null },
      { albumId: album.id, slug: "active-inherit-2", stripMetadata: null, revokedAt: null },
      { albumId: album.id, slug: "revoked-inherit", stripMetadata: null, revokedAt: new Date() },
      { albumId: album.id, slug: "active-override", stripMetadata: true, revokedAt: null },
    ]);

    const res = await settingsActions.updateOrganizationSettingsAction({
      name: "Atelier",
      stripMetadata: false,
    });
    expect(res.ok).toBe(true);

    const page = await (
      await auditRoute.GET(new Request("http://localhost:3000/api/admin/audit?category=privacy"))
    ).json();
    expect(page.events[0].affectedCount).toBe(2);
  });
});
