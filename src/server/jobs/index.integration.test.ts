import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { photos } from "@/server/db/schema";
import { createThumbnailCache } from "@/server/drive/thumb-cache";
import { buildJpeg, segment } from "@/test/jpeg";

const databaseUrl = process.env.TEST_DATABASE_URL;

type DbInstance = ReturnType<(typeof import("@/server/db/client"))["getDb"]>;
type AlbumRepo = ReturnType<
  (typeof import("@/server/albums/repository"))["createDrizzleAlbumRepository"]
>;

let db: DbInstance;
let albumRepo: AlbumRepo;
let closeDb: () => Promise<void>;
let boss: PgBoss;
let cacheDir: string;

const sampleJpeg = buildJpeg([segment(0xe1, "Exif\0\0GPS 1.23,4.56")]);

async function resetDatabase(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE organizations, users, sessions, accounts, verifications RESTART IDENTITY CASCADE`,
  );
}

describe.skipIf(!databaseUrl)("background jobs integration", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    cacheDir = await mkdtemp(join(tmpdir(), "potokuadrat-jobs-int-"));

    const dbModule = await import("@/server/db/client");
    const albumRepoModule = await import("@/server/albums/repository");
    db = dbModule.getDb();
    closeDb = dbModule.closeDb;
    albumRepo = albumRepoModule.createDrizzleAlbumRepository(db);

    await resetDatabase();
    await db.execute(
      sql`INSERT INTO users (id, name, email, role) VALUES ('user-1', 'Owner', 'owner@example.com', 'admin')`,
    );

    boss = new PgBoss({ connectionString: databaseUrl!, schema: "pgboss" });
    await boss.start();
  });

  afterAll(async () => {
    if (boss) {
      await boss.stop({ graceful: false });
    }
    if (cacheDir) {
      await rm(cacheDir, { recursive: true, force: true });
    }
    if (db) {
      await db.execute(sql`DROP SCHEMA IF EXISTS pgboss CASCADE`);
      await resetDatabase();
      await closeDb();
    }
  });

  it("creates queues, registers daily cleanup schedule idempotently, and warms album thumbnails against Postgres", async () => {
    const {
      CLEANUP_CRON,
      CLEANUP_JOB,
      enqueueSendInvite,
      enqueueSendMagicLink,
      enqueueSendShareEmail,
      enqueueWarmThumbnails,
      ensureQueues,
      registerWorkers,
      SEND_INVITE_JOB,
      SEND_MAGIC_LINK_JOB,
      SEND_SHARE_EMAIL_JOB,
      WARM_THUMBNAILS_JOB,
    } = await import("./index");
    const { warmAlbumThumbnails } = await import("@/server/albums/warm");
    const { runCleanup } = await import("./cleanup");
    const { createDrizzleAnalyticsCleanupRepository } = await import(
      "@/server/analytics/repository"
    );

    const folders = await albumRepo.ensureDriveFolders("user-1", [
      { driveFolderId: "jobs-folder-1", name: "Jobs Folder", recursive: false },
    ]);
    const album = await albumRepo.createAlbum({
      ownerUserId: "user-1",
      title: "Jobs Album",
      slug: "jobs-album",
      folderIds: [folders[0].id],
    });
    await albumRepo.upsertPhotos(album.id, [
      {
        driveFileId: "jobsFile00001",
        name: "01.jpg",
        mimeType: "image/jpeg",
        width: 1200,
        height: 800,
        bytes: 500,
        takenAt: null,
        driveModifiedAt: null,
        sortIndex: 0,
      },
      {
        driveFileId: "jobsFile00002",
        name: "02.jpg",
        mimeType: "image/jpeg",
        width: 1200,
        height: 800,
        bytes: 500,
        takenAt: null,
        driveModifiedAt: null,
        sortIndex: 1,
      },
    ]);

    // Enqueueing warm twice before workers poll coalesces via policy: "short" + singletonKey.
    await ensureQueues(boss);
    await enqueueWarmThumbnails(album.id, boss);
    await enqueueWarmThumbnails(album.id, boss);
    const queued = await boss.findJobs(WARM_THUMBNAILS_JOB, { queued: true });
    expect(queued).toHaveLength(1);
    await boss.deleteQueuedJobs(WARM_THUMBNAILS_JOB);

    // Mail queues use policy: "standard" so concurrent recipients are never coalesced.
    await enqueueSendMagicLink(
      { to: "one@example.com", url: "https://gallery.test/s/slug?token=tok1" },
      boss,
    );
    await enqueueSendMagicLink(
      { to: "two@example.com", url: "https://gallery.test/s/slug?token=tok2" },
      boss,
    );
    await enqueueSendShareEmail(
      { to: "three@example.com", url: "https://gallery.test/s/slug", albumTitle: "Jobs Album" },
      boss,
    );
    await enqueueSendInvite(
      { to: "four@example.com", inviteUrl: "https://gallery.test/invite?token=inv1", role: "member" },
      boss,
    );
    expect(await boss.findJobs(SEND_MAGIC_LINK_JOB, { queued: true })).toHaveLength(2);
    expect(await boss.findJobs(SEND_SHARE_EMAIL_JOB, { queued: true })).toHaveLength(1);
    expect(await boss.findJobs(SEND_INVITE_JOB, { queued: true })).toHaveLength(1);
    await boss.deleteQueuedJobs(SEND_MAGIC_LINK_JOB);
    await boss.deleteQueuedJobs(SEND_SHARE_EMAIL_JOB);
    await boss.deleteQueuedJobs(SEND_INVITE_JOB);

    const cache = createThumbnailCache({
      dir: cacheDir,
      maxFiles: 1,
      drive: {
        fetchThumbnail: vi.fn(async (photo) => {
          if (photo.id === "jobsFile00002") {
            throw new Error("Upstream 404");
          }
          return { body: sampleJpeg, contentType: "image/jpeg" };
        }),
      },
    });

    const analyticsCleanup = createDrizzleAnalyticsCleanupRepository(db);
    const deps = {
      indexAlbum: vi.fn(async () => ({})),
      markAlbumFailed: vi.fn(async () => {}),
      warmAlbum: (albumId: string) =>
        warmAlbumThumbnails(albumId, { repository: albumRepo, cache }, { mode: "clean" }),
      runCleanup: () =>
        runCleanup({
          analytics: analyticsCleanup,
          enforceCacheLimits: () => cache.enforceLimits(),
        }),
      sendMagicLink: vi.fn(async () => ({ sent: true as const, messageId: "<ml>" })),
      sendShareEmail: vi.fn(async () => ({ sent: true as const, messageId: "<sh>" })),
      sendInvite: vi.fn(async () => ({ sent: true as const, messageId: "<inv>" })),
    };

    // Registering workers twice must stay idempotent and keep one cleanup schedule.
    await registerWorkers(boss, deps);
    await registerWorkers(boss, deps);

    const schedules = await boss.getSchedules(CLEANUP_JOB);
    expect(schedules).toHaveLength(1);
    expect(schedules[0]).toMatchObject({ name: CLEANUP_JOB, cron: CLEANUP_CRON, timezone: "UTC" });

    // Execute warmAlbumThumbnails directly against real Postgres + disk cache.
    const warmResult = await deps.warmAlbum(album.id);
    expect(warmResult).toEqual({ warmed: 1, failed: 1, skipped: 0 });
    expect(await readdir(cacheDir)).toEqual(["jobsFile00001-400-clean.jpg"]);

    const cleanupResult = await deps.runCleanup();
    expect(cleanupResult.cacheFilesRemoved).toBe(0);

    const rows = await db
      .select({
        driveFileId: photos.driveFileId,
        thumbStatus: photos.thumbStatus,
        error: photos.error,
      })
      .from(photos)
      .where(eq(photos.albumId, album.id));
    expect(rows.find((r) => r.driveFileId === "jobsFile00001")).toEqual({
      driveFileId: "jobsFile00001",
      thumbStatus: "ready",
      error: null,
    });
    expect(rows.find((r) => r.driveFileId === "jobsFile00002")).toEqual({
      driveFileId: "jobsFile00002",
      thumbStatus: "failed",
      error: "Upstream 404",
    });

    // Ensure album itself remains intact (not marked failed).
    const albumRecord = await albumRepo.getAlbum(album.id);
    expect(albumRecord?.status).toBe("indexing");

    await albumRepo.deleteAlbum(album.id);
  });
});
