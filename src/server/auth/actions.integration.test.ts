import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Exercises the real setup and login server actions against a disposable Postgres.
 * `redirect()` throws in a non-Next runtime, which is what the assertions look for.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type SetupAction = (typeof import("@/app/(auth)/setup/actions"))["setupAction"];
type LoginAction = (typeof import("@/app/(auth)/login/actions"))["loginAction"];

let db: DbInstance;
let closeDb: () => Promise<void>;
let setupAction: SetupAction;
let loginAction: LoginAction;
let brandingTmpDir: string;

const admin = {
  name: "Gallery Admin",
  email: "admin@example.com",
  password: "correct horse battery staple",
  organizationName: "Atelier Kusuma",
};

function setupForm(overrides?: {
  password?: string;
  accent?: string;
  logoFile?: File;
  externalLogo?: string;
}): FormData {
  const formData = new FormData();
  formData.set("name", admin.name);
  formData.set("email", admin.email);
  formData.set("password", overrides?.password ?? admin.password);
  formData.set("organizationName", admin.organizationName);
  if (overrides?.accent !== undefined) {
    formData.set("accent", overrides.accent);
  }
  if (overrides?.logoFile) {
    formData.set("logoFile", overrides.logoFile);
  }
  if (overrides?.externalLogo !== undefined) {
    formData.set("logo", overrides.externalLogo);
  }
  return formData;
}

function loginForm(email: string, password: string, redirectTo?: string): FormData {
  const formData = new FormData();
  formData.set("email", email);
  formData.set("password", password);
  if (redirectTo !== undefined) {
    formData.set("redirectTo", redirectTo);
  }
  return formData;
}

async function resetDatabase(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE organizations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

describe.skipIf(!databaseUrl)("setup and login actions", () => {
  beforeAll(async () => {
    brandingTmpDir = await mkdtemp(path.join(os.tmpdir(), "pk-setup-brand-"));
    process.env.BRANDING_DIR = brandingTmpDir;
    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(48, "x");
    process.env.BETTER_AUTH_URL = "http://localhost:3000";

    const dbModule = await import("@/server/db/client");
    const setupModule = await import("@/app/(auth)/setup/actions");
    const loginModule = await import("@/app/(auth)/login/actions");

    db = dbModule.getDb();
    closeDb = dbModule.closeDb;
    setupAction = setupModule.setupAction;
    loginAction = loginModule.loginAction;

    await resetDatabase();
  });

  afterAll(async () => {
    await resetDatabase();
    await closeDb();
    delete process.env.BRANDING_DIR;
    await rm(brandingTmpDir, { recursive: true, force: true });
  });

  it("rejects 11-char passwords, low-contrast accents, and invalid logo uploads before writing files", async () => {
    const shortPassword = await setupAction({}, setupForm({ password: "elevenchars" }));
    expect(shortPassword.error).toMatch(/12 characters/i);

    const lowContrast = await setupAction({}, setupForm({ accent: "#888888" }));
    expect(lowContrast.error).toMatch(/4\.5:1/i);

    const badLogo = await setupAction(
      {},
      setupForm({ logoFile: new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }) }),
    );
    expect(badLogo.error).toMatch(/PNG, JPEG, or WebP/i);

    const files = await readdir(brandingTmpDir);
    expect(files).toEqual([]);
  });

  it("creates the organization with uploaded local logo and promotes the first user to admin", async () => {
    const pngLogo = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "studio.png", {
      type: "image/png",
    });

    await expect(
      setupAction(
        {},
        setupForm({
          accent: "#2e6bc4",
          logoFile: pngLogo,
          externalLogo: "https://evil.example/logo.png",
        }),
      ),
    ).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });

    const organizations = await db.execute<{
      name: string;
      strip_metadata: boolean;
      accent: string | null;
      logo: string | null;
    }>(sql`SELECT name, strip_metadata, accent, logo FROM organizations`);
    expect(organizations.rows).toHaveLength(1);
    expect(organizations.rows[0]?.name).toBe(admin.organizationName);
    expect(organizations.rows[0]?.strip_metadata).toBe(true);
    expect(organizations.rows[0]?.accent).toBe("#2e6bc4");
    expect(organizations.rows[0]?.logo).toMatch(/^\/api\/branding\/logo\/[0-9a-f-]+\.png$/i);

    const files = await readdir(brandingTmpDir);
    expect(files).toHaveLength(1);
    expect(organizations.rows[0]?.logo).toBe(`/api/branding/logo/${files[0]}`);

    const users = await db.execute<{ email: string; role: string }>(
      sql`SELECT email, role FROM users`,
    );
    expect(users.rows).toEqual([{ email: admin.email, role: "admin" }]);
  });

  it("refuses to run setup twice and does not write uploaded logos once a user exists", async () => {
    const filesBefore = await readdir(brandingTmpDir);
    const secondLogo = new File([new Uint8Array([137, 80, 78, 71])], "second.png", {
      type: "image/png",
    });
    const state = await setupAction({}, setupForm({ logoFile: secondLogo }));

    expect(state.error).toMatch(/already complete/i);
    expect(await readdir(brandingTmpDir)).toEqual(filesBefore);
  });

  it("rejects a wrong password and redirects on the right one", async () => {
    const failure = await loginAction({}, loginForm(admin.email, "wrong password"));
    expect(failure.error).toMatch(/invalid email or password/i);
    expect(failure.fields?.email).toBe(admin.email);

    await expect(loginAction({}, loginForm(admin.email, admin.password))).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  });

  it("redirects to the requested same-origin path", async () => {
    await expect(
      loginAction({}, loginForm(admin.email, admin.password, "/admin/albums?view=grid")),
    ).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/admin/albums?view=grid;307;",
    });
  });

  it("ignores redirect targets that leave the origin", async () => {
    const unsafeTargets = [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "https://evil.example",
      " /\\evil.example",
      "/..//evil.example",
    ];

    for (const target of unsafeTargets) {
      await expect(
        loginAction({}, loginForm(admin.email, admin.password, target)),
        `target ${JSON.stringify(target)}`,
      ).rejects.toMatchObject({
        digest: "NEXT_REDIRECT;replace;/admin;307;",
      });
    }
  });

  it("allows a member account to sign in and redirects to /admin", async () => {
    await db.execute(sql`UPDATE users SET role = 'member'`);
    await db.execute(sql`DELETE FROM sessions`);

    await expect(loginAction({}, loginForm(admin.email, admin.password))).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/admin;307;",
    });

    const sessions = await db.execute<{ id: string }>(sql`SELECT id FROM sessions`);
    expect(sessions.rows.length).toBeGreaterThan(0);

    await db.execute(sql`UPDATE users SET role = 'admin'`);
  });

  it("rejects a disabled account without leaving a session behind", async () => {
    await db.execute(sql`UPDATE users SET disabled_at = now()`);
    await db.execute(sql`DELETE FROM sessions`);

    const state = await loginAction({}, loginForm(admin.email, admin.password));

    expect(state.error).toMatch(/invalid email or password/i);
    expect(state.fields?.email).toBe(admin.email);

    const sessions = await db.execute<{ id: string }>(sql`SELECT id FROM sessions`);
    expect(sessions.rows).toEqual([]);

    await db.execute(sql`UPDATE users SET disabled_at = NULL`);
  });
});
