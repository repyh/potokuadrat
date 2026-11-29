import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { clientSessions, downloadEvents, favorites, viewEvents } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;

const ALBUM_ID = "00000000-0000-4000-8000-000000000001";
const PHOTO_1 = "10000000-0000-4000-8000-000000000001";
const PHOTO_2 = "10000000-0000-4000-8000-000000000002";

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type Repository = ReturnType<
  (typeof import("./admin-repository"))["createDrizzleShareAdminRepository"]
>;

let db: DbInstance;
let repository: Repository;
let closeDb: () => Promise<void>;

async function resetDatabase(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE organizations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

describe.skipIf(!databaseUrl)("share admin repository", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    const dbModule = await import("@/server/db/client");
    const repositoryModule = await import("./admin-repository");

    db = dbModule.getDb();
    closeDb = dbModule.closeDb;
    repository = repositoryModule.createDrizzleShareAdminRepository(db);

    await resetDatabase();

    await db.execute(sql`INSERT INTO organizations (name) VALUES ('Org')`);
    await db.execute(
      sql`INSERT INTO users (id, name, email, role) VALUES ('user-1', 'Owner', 'owner@example.com', 'admin')`,
    );
    await db.execute(
      sql`INSERT INTO users (id, name, email, role) VALUES ('user-2', 'Other', 'other@example.com', 'admin')`,
    );
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES (${ALBUM_ID}, 'album-1', 'Album', 'ready', 'user-1')`,
    );
    await db.execute(sql`
      INSERT INTO photos (id, album_id, drive_file_id, name, width, height)
      VALUES
        (${PHOTO_1}, ${ALBUM_ID}, 'drive-1', 'TOP2.jpg', 6000, 4000),
        (${PHOTO_2}, ${ALBUM_ID}, 'drive-2', 'TOP10.jpg', 4000, 6000)
    `);
  });

  afterAll(async () => {
    await resetDatabase();
    await closeDb();
  });

  async function createShare(
    overrides: {
      slug?: string;
      photoIds?: string[] | null;
      albumId?: string;
      mode?: "public" | "password" | "magic_link";
      expiresAt?: Date | null;
    } = {},
  ) {
    return repository.createShare({
      albumId: overrides.albumId ?? ALBUM_ID,
      slug: overrides.slug ?? `share-${Math.random().toString(36).slice(2, 10)}`,
      mode: overrides.mode ?? "public",
      passwordHash: null,
      expiresAt: overrides.expiresAt ?? null,
      allowDownload: true,
      allowedQualities: ["original", "web"],
      stripMetadata: null,
      branding: null,
      photoIds: overrides.photoIds ?? null,
    });
  }

  it("creates a share with a frozen subset and reads it back", async () => {
    const shareId = await createShare({ photoIds: [PHOTO_2, PHOTO_1] });

    const detail = await repository.findDetail(shareId, "user-1");

    expect(detail).toMatchObject({
      id: shareId,
      albumId: ALBUM_ID,
      mode: "public",
      hasPassword: false,
      photoCount: 2,
      recipientCount: 0,
    });
    expect(detail?.photoIds?.slice().sort()).toEqual([PHOTO_1, PHOTO_2]);

    expect(await repository.findDetail(shareId, "user-2")).toBeNull();
  });

  it("keeps a whole-album share on null photos", async () => {
    const shareId = await createShare();

    const detail = await repository.findDetail(shareId, "user-1");

    expect(detail?.photoIds).toBeNull();
    expect(detail?.photoCount).toBe(0);
  });

  it("counts views, photo views, downloads, favorites, and unique visitors across all queries", async () => {
    const shareId = await createShare({ slug: "analytics-aggregates-probe", mode: "magic_link" });
    const sessionId = "40000000-0000-4000-8000-000000000010";
    const earlier = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const latest = new Date(Date.now() - 30 * 60 * 1000);

    await db.insert(viewEvents).values([
      { shareId, photoId: null, visitorHash: "visitor-a", createdAt: earlier },
      { shareId, photoId: null, visitorHash: "visitor-b", createdAt: earlier },
      { shareId, photoId: PHOTO_1, visitorHash: "visitor-a", createdAt: latest },
      { shareId, photoId: PHOTO_2, visitorHash: "visitor-b", createdAt: earlier },
    ]);
    await db.insert(downloadEvents).values([
      { shareId, photoId: PHOTO_1, quality: "original", visitorHash: "visitor-a", createdAt: earlier },
      { shareId, photoId: null, quality: "original", visitorHash: "visitor-c", createdAt: earlier },
      { shareId, photoId: PHOTO_2, quality: "web", visitorHash: "visitor-c", createdAt: earlier },
    ]);
    await db.execute(sql`
      INSERT INTO client_sessions (id, share_id, email, expires_at)
      VALUES (${sessionId}, ${shareId}, 'fav@example.com', now() + interval '1 day')
    `);
    await db.execute(sql`
      INSERT INTO favorites (client_session_id, photo_id)
      VALUES
        (${sessionId}, ${PHOTO_1}),
        (${sessionId}, ${PHOTO_2})
    `);

    const expected = {
      visits: 2,
      photoViews: 2,
      uniqueVisitors: 3,
      favoritesCount: 2,
      downloadsOriginal: 2,
      downloadsWeb: 1,
    };

    const owned = (await repository.listByAlbum(ALBUM_ID, "user-1")).find(
      (share) => share.id === shareId,
    );
    expect(owned).toMatchObject(expected);
    expect(owned?.lastVisitAt && new Date(owned.lastVisitAt).toISOString()).toBe(
      latest.toISOString(),
    );

    const detail = await repository.findDetail(shareId, "user-1");
    expect(detail).toMatchObject(expected);

    const listed = await repository.listAll("user-1", {
      search: "analytics-aggregates-probe",
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(listed.rows[0]).toMatchObject(expected);
  });


  it("lists every owned share with album, filters, search, and paging", async () => {
    const PROBE_ALBUM = "00000000-0000-4000-8000-0000000000a1";
    const FOREIGN_ALBUM = "00000000-0000-4000-8000-0000000000a2";
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES (${PROBE_ALBUM}, 'index-probe', 'Index Probe', 'ready', 'user-1')`,
    );
    await db.execute(
      sql`INSERT INTO albums (id, slug, title, status, owner_user_id) VALUES (${FOREIGN_ALBUM}, 'index-probe-foreign', 'Index Probe Foreign', 'ready', 'user-2')`,
    );

    const older = await createShare({ albumId: PROBE_ALBUM, mode: "password" });
    const newer = await createShare({
      albumId: PROBE_ALBUM,
      expiresAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    });
    await createShare({ albumId: FOREIGN_ALBUM });

    const first = await repository.listAll("user-1", {
      search: "index probe",
      sort: "newest",
      offset: 0,
      limit: 1,
    });
    expect(first.total).toBe(2);
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0]).toMatchObject({
      id: newer,
      albumSlug: "index-probe",
      albumTitle: "Index Probe",
    });

    const second = await repository.listAll("user-1", {
      search: "index probe",
      sort: "newest",
      offset: 1,
      limit: 1,
    });
    expect(second.rows.map((row) => row.id)).toEqual([older]);

    const passwordOnly = await repository.listAll("user-1", {
      search: "index probe",
      mode: "password",
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(passwordOnly.total).toBe(1);
    expect(passwordOnly.rows[0].id).toBe(older);

    const live = await repository.listAll("user-1", {
      search: "index probe",
      expired: false,
      sort: "expiring",
      offset: 0,
      limit: 10,
    });
    expect(live.total).toBe(2);
    expect(live.rows[0].id).toBe(newer);

    const expired = await repository.listAll("user-1", {
      search: "index probe",
      expired: true,
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(expired.total).toBe(0);

    const foreign = await repository.listAll("user-2", {
      search: "index probe",
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(foreign.total).toBe(1);
    expect(foreign.rows[0].albumSlug).toBe("index-probe-foreign");
  });

  it("matches shares.slug case-insensitively in listAll search", async () => {
    const shareId = await createShare({ slug: "Unique-Wedding-Link" });
    await createShare({ slug: "other-link" });

    const found = await repository.listAll("user-1", {
      search: "wedding-link",
      sort: "newest",
      offset: 0,
      limit: 10,
    });

    expect(found.total).toBe(1);
    expect(found.rows[0]).toMatchObject({ id: shareId, slug: "Unique-Wedding-Link" });
  });

  it("lists shares only for the album owner", async () => {
    const shareId = await createShare();

    const owned = await repository.listByAlbum(ALBUM_ID, "user-1");
    expect(owned.map((row) => row.id)).toContain(shareId);

    expect(await repository.listByAlbum(ALBUM_ID, "user-2")).toEqual([]);
    expect(await repository.albumOwnedBy(ALBUM_ID, "user-1")).toBe(true);
    expect(await repository.albumOwnedBy(ALBUM_ID, "user-2")).toBe(false);
  });

  it("updates policy and replaces the subset", async () => {
    const shareId = await createShare({ photoIds: [PHOTO_1] });

    await repository.updateShare(shareId, {
      allowDownload: false,
      allowedQualities: ["web"],
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      photoIds: [PHOTO_2],
    });

    const detail = await repository.findDetail(shareId, "user-1");
    expect(detail).toMatchObject({
      allowDownload: false,
      allowedQualities: ["web"],
      photoCount: 1,
    });
    expect(detail?.expiresAt?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(detail?.photoIds).toEqual([PHOTO_2]);

    await repository.updateShare(shareId, { photoIds: null });
    expect((await repository.findDetail(shareId, "user-1"))?.photoIds).toBeNull();
  });

  it("upserts recipients and rotates their token", async () => {
    const shareId = await createShare();

    const first = await repository.upsertRecipient(
      shareId,
      "guest@example.com",
      "hash-1",
      new Date(Date.now() + 60_000),
    );
    const second = await repository.upsertRecipient(
      shareId,
      "guest@example.com",
      "hash-2",
      new Date(Date.now() + 120_000),
    );

    expect(second.id).toBe(first.id);
    expect(await repository.listRecipients(shareId)).toHaveLength(1);

    const rotated = await repository.replaceRecipientToken(
      shareId,
      first.id,
      "hash-3",
      new Date(Date.now() + 180_000),
    );
    expect(rotated?.id).toBe(first.id);

    expect(await repository.replaceRecipientToken(shareId, "30000000-0000-4000-8000-000000000099", "hash-4", new Date())).toBeNull();

    await repository.removeRecipient(shareId, first.id);
    expect(await repository.listRecipients(shareId)).toEqual([]);
  });

  it("cascades sessions and favorites when a share is deleted", async () => {
    const shareId = await createShare();

    await db.execute(sql`
      INSERT INTO client_sessions (id, share_id, email, expires_at)
      VALUES ('40000000-0000-4000-8000-000000000001', ${shareId}, 'guest@example.com', now() + interval '1 day')
    `);
    await db.execute(sql`
      INSERT INTO favorites (client_session_id, photo_id)
      VALUES ('40000000-0000-4000-8000-000000000001', ${PHOTO_1})
    `);

    await repository.deleteShare(shareId);

    const [sessions] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(clientSessions)
      .where(eq(clientSessions.shareId, shareId));
    const [favoriteRows] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(favorites)
      .where(eq(favorites.clientSessionId, "40000000-0000-4000-8000-000000000001"));

    expect(sessions.count).toBe(0);
    expect(favoriteRows.count).toBe(0);
    expect(await repository.findDetail(shareId, "user-1")).toBeNull();
  });

  it("soft-revokes a share while preserving analytics, sessions, favorites, and slug reservation", async () => {
    const reservedSlug = "revoked-slug-probe";
    const shareId = await createShare({ slug: reservedSlug });
    const sessionId = "40000000-0000-4000-8000-000000000002";

    await db.insert(viewEvents).values([
      { shareId, photoId: null, visitorHash: "visitor-revoked" },
      { shareId, photoId: PHOTO_1, visitorHash: "visitor-revoked-2" },
    ]);
    await db.insert(downloadEvents).values([
      { shareId, photoId: PHOTO_1, quality: "original", visitorHash: "visitor-revoked" },
      { shareId, photoId: null, quality: "web", visitorHash: "visitor-revoked-3" },
    ]);
    await db.execute(sql`
      INSERT INTO client_sessions (id, share_id, email, expires_at)
      VALUES (${sessionId}, ${shareId}, 'guest@example.com', now() + interval '1 day')
    `);
    await db.execute(sql`
      INSERT INTO favorites (client_session_id, photo_id)
      VALUES (${sessionId}, ${PHOTO_1})
    `);

    const revokedAt = new Date("2026-11-25T10:00:00.000Z");
    await repository.revokeShare(shareId, revokedAt);
    await repository.revokeShare(shareId, new Date("2026-11-26T10:00:00.000Z"));

    const expectedAggregates = {
      visits: 1,
      photoViews: 1,
      uniqueVisitors: 3,
      favoritesCount: 1,
      downloadsOriginal: 1,
      downloadsWeb: 1,
    };

    const detail = await repository.findDetail(shareId, "user-1");
    expect(detail?.revokedAt).toBeInstanceOf(Date);
    expect((detail?.revokedAt as Date).toISOString()).toBe(revokedAt.toISOString());
    expect(detail).toMatchObject(expectedAggregates);

    const byAlbum = (await repository.listByAlbum(ALBUM_ID, "user-1")).find(
      (row) => row.id === shareId,
    );
    expect((byAlbum?.revokedAt as Date).toISOString()).toBe(revokedAt.toISOString());
    expect(byAlbum).toMatchObject(expectedAggregates);

    const listedAll = await repository.listAll("user-1", {
      search: reservedSlug,
      sort: "newest",
      offset: 0,
      limit: 10,
    });
    expect(listedAll.total).toBe(1);
    expect((listedAll.rows[0].revokedAt as Date).toISOString()).toBe(revokedAt.toISOString());
    expect(listedAll.rows[0]).toMatchObject(expectedAggregates);

    const [views] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(viewEvents)
      .where(eq(viewEvents.shareId, shareId));
    const [downloads] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(downloadEvents)
      .where(eq(downloadEvents.shareId, shareId));
    const [sessions] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(clientSessions)
      .where(eq(clientSessions.shareId, shareId));
    const [favoriteRows] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(favorites)
      .where(eq(favorites.clientSessionId, sessionId));

    expect(views.count).toBe(2);
    expect(downloads.count).toBe(2);
    expect(sessions.count).toBe(1);
    expect(favoriteRows.count).toBe(1);

    await expect(createShare({ slug: reservedSlug })).rejects.toThrow();
  });
});
