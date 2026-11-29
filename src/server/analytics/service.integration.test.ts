import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { downloadEvents, viewEvents } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;

const ALBUM_ID = "00000000-0000-4000-8000-0000000000b1";
const SHARE_ID = "00000000-0000-4000-8000-0000000000b2";
const PHOTO_1 = "00000000-0000-4000-8000-0000000000b3";
const PHOTO_2 = "00000000-0000-4000-8000-0000000000b4";
const SESSION_ID = "00000000-0000-4000-8000-0000000000b5";

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type Service = ReturnType<(typeof import("./service"))["createAnalyticsService"]>;
type CleanupRepository = ReturnType<
  (typeof import("./repository"))["createDrizzleAnalyticsCleanupRepository"]
>;
type AdminRepository = ReturnType<
  (typeof import("@/server/shares/admin-repository"))["createDrizzleShareAdminRepository"]
>;

let db: DbInstance;
let service: Service;
let cleanupRepository: CleanupRepository;
let adminRepository: AdminRepository;
let closeDb: () => Promise<void>;

const NOW = new Date("2026-11-23T08:30:00.000Z");

async function resetDatabase(): Promise<void> {
  await db.execute(sql`TRUNCATE TABLE view_events, download_events RESTART IDENTITY CASCADE`);
  await db.execute(
    sql`TRUNCATE TABLE organizations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

describe.skipIf(!databaseUrl)("analytics service", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    const dbModule = await import("@/server/db/client");
    const repositoryModule = await import("./repository");
    const serviceModule = await import("./service");
    const adminModule = await import("@/server/shares/admin-repository");

    db = dbModule.getDb();
    closeDb = dbModule.closeDb;
    adminRepository = adminModule.createDrizzleShareAdminRepository(db);
    cleanupRepository = repositoryModule.createDrizzleAnalyticsCleanupRepository(db);
    service = serviceModule.createAnalyticsService({
      repository: repositoryModule.createDrizzleAnalyticsEventRepository(db),
      now: () => NOW,
    });

    await resetDatabase();
    await db.execute(
      sql`INSERT INTO users (id, name, email, role) VALUES ('user-1', 'Owner', 'owner@example.com', 'admin')`,
    );
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES (${ALBUM_ID}, 'view-album', 'View Album', 'ready', 'user-1')`,
    );
    await db.execute(sql`
      INSERT INTO photos (id, album_id, drive_file_id, name, width, height)
      VALUES
        (${PHOTO_1}, ${ALBUM_ID}, 'drive-1', 'One.jpg', 6000, 4000),
        (${PHOTO_2}, ${ALBUM_ID}, 'drive-2', 'Two.jpg', 4000, 6000)
    `);
    await db.execute(
      sql`INSERT INTO shares (id, album_id, slug, mode) VALUES (${SHARE_ID}, ${ALBUM_ID}, 'view-share', 'magic_link')`,
    );
  });

  afterAll(async () => {
    await resetDatabase();
    await closeDb();
  });

  it("records a hashed view and surfaces it through the admin share list", async () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" });

    await service.recordGalleryView(SHARE_ID, headers);

    const result = await db.execute<{ visitor_hash: string }>(
      sql`SELECT visitor_hash FROM view_events WHERE share_id = ${SHARE_ID}`,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].visitor_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.rows[0].visitor_hash).not.toContain("203.0.113.9");

    const shares = await adminRepository.listByAlbum(ALBUM_ID, "user-1");
    expect(shares[0].visits).toBe(1);
    expect(new Date(shares[0].lastVisitAt ?? "").toISOString()).toBe(NOW.toISOString());
  });

  it("counts every page view, not one per visitor per day", async () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.9" });

    await service.recordGalleryView(SHARE_ID, headers);
    await service.recordGalleryView(SHARE_ID, headers);

    const shares = await adminRepository.listByAlbum(ALBUM_ID, "user-1");
    expect(shares[0].visits).toBe(3);
    expect(shares[0].uniqueVisitors).toBe(1);
  });

  it("tracks photo views, downloads, unique visitors, and favorites across soft-revocation", async () => {
    const visitorA = new Headers({ "x-forwarded-for": "203.0.113.9" });
    const visitorB = new Headers({ "x-real-ip": "198.51.100.4" });
    const visitorC = new Headers({ "x-forwarded-for": "192.0.2.77" });

    expect(await service.recordPhotoView(SHARE_ID, PHOTO_1, visitorA)).toBe(true);
    expect(await service.recordPhotoView(SHARE_ID, PHOTO_2, visitorB)).toBe(true);

    await service.recordDownload(SHARE_ID, { photoId: PHOTO_1, quality: "original" }, visitorA);
    await service.recordDownload(SHARE_ID, { photoId: null, quality: "original" }, visitorB);
    await service.recordDownload(SHARE_ID, { photoId: PHOTO_2, quality: "web" }, visitorC);

    await db.execute(sql`
      INSERT INTO client_sessions (id, share_id, email, expires_at)
      VALUES (${SESSION_ID}, ${SHARE_ID}, 'guest@example.com', now() + interval '1 day')
    `);
    await db.execute(sql`
      INSERT INTO favorites (client_session_id, photo_id)
      VALUES
        (${SESSION_ID}, ${PHOTO_1}),
        (${SESSION_ID}, ${PHOTO_2})
    `);

    const downloadRows = await db.execute<{ visitor_hash: string; photo_id: string | null }>(
      sql`SELECT visitor_hash, photo_id FROM download_events WHERE share_id = ${SHARE_ID}`,
    );
    expect(downloadRows.rows).toHaveLength(3);
    for (const row of downloadRows.rows) {
      expect(row.visitor_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.visitor_hash).not.toContain("203.0.113.9");
      expect(row.visitor_hash).not.toContain("198.51.100.4");
      expect(row.visitor_hash).not.toContain("192.0.2.77");
    }

    const expectedCounts = {
      visits: 3,
      photoViews: 2,
      uniqueVisitors: 3,
      favoritesCount: 2,
      downloadsOriginal: 2,
      downloadsWeb: 1,
    };

    expect(await adminRepository.findDetail(SHARE_ID, "user-1")).toMatchObject(expectedCounts);

    // Soft-revoking the share must preserve every analytics aggregate.
    await adminRepository.revokeShare(SHARE_ID, new Date("2026-11-24T00:00:00.000Z"));

    expect(await adminRepository.findDetail(SHARE_ID, "user-1")).toMatchObject(expectedCounts);
    const byAlbum = await adminRepository.listByAlbum(ALBUM_ID, "user-1");
    expect(byAlbum[0]).toMatchObject(expectedCounts);
    const all = await adminRepository.listAll("user-1", {
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(all.rows[0]).toMatchObject(expectedCounts);
  });

  it("prunes view and download events older than cutoff while keeping newer rows idempotently", async () => {
    const cutoff = new Date("2026-01-01T00:00:00.000Z");
    const oldAt = new Date("2025-12-31T23:59:59.000Z");
    const exactCutoffAt = new Date("2026-01-01T00:00:00.000Z");
    const freshAt = new Date("2026-06-01T12:00:00.000Z");

    await db.insert(viewEvents).values([
      { shareId: SHARE_ID, visitorHash: "old-view", createdAt: oldAt },
      { shareId: SHARE_ID, photoId: PHOTO_1, visitorHash: "old-photo-view", createdAt: oldAt },
      { shareId: SHARE_ID, visitorHash: "boundary-view", createdAt: exactCutoffAt },
      { shareId: SHARE_ID, photoId: PHOTO_2, visitorHash: "fresh-photo-view", createdAt: freshAt },
    ]);
    await db.insert(downloadEvents).values([
      { shareId: SHARE_ID, quality: "web", visitorHash: "old-dl", createdAt: oldAt },
      { shareId: SHARE_ID, photoId: PHOTO_1, quality: "original", visitorHash: "fresh-dl", createdAt: freshAt },
    ]);

    const first = await cleanupRepository.pruneOlderThan(cutoff);
    expect(first).toEqual({ viewEventsDeleted: 2, downloadEventsDeleted: 1 });

    // Re-running with the same cutoff deletes nothing more.
    const second = await cleanupRepository.pruneOlderThan(cutoff);
    expect(second).toEqual({ viewEventsDeleted: 0, downloadEventsDeleted: 0 });

    const remainingViews = await db
      .select({ visitorHash: viewEvents.visitorHash })
      .from(viewEvents);
    expect(remainingViews.map((r) => r.visitorHash)).not.toContain("old-view");
    expect(remainingViews.map((r) => r.visitorHash)).not.toContain("old-photo-view");
    expect(remainingViews.map((r) => r.visitorHash)).toContain("boundary-view");
    expect(remainingViews.map((r) => r.visitorHash)).toContain("fresh-photo-view");

    const remainingDownloads = await db
      .select({ visitorHash: downloadEvents.visitorHash })
      .from(downloadEvents);
    expect(remainingDownloads.map((r) => r.visitorHash)).not.toContain("old-dl");
    expect(remainingDownloads.map((r) => r.visitorHash)).toContain("fresh-dl");
  });
});
