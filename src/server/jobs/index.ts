import "server-only";

import type { Job, PgBoss } from "pg-boss";

import { getBoss } from "./boss";
import type { CleanupResult } from "./cleanup";

export const INDEX_ALBUM_JOB = "index-album";
export const WARM_THUMBNAILS_JOB = "warm-thumbnails";
export const CLEANUP_JOB = "cleanup";
export const CLEANUP_CRON = "0 3 * * *";

export interface IndexAlbumJobData {
  albumId: string;
  mode?: "full" | "incremental";
}

export interface WarmThumbnailsJobData {
  albumId: string;
}

const QUEUE_NAMES = [INDEX_ALBUM_JOB, WARM_THUMBNAILS_JOB, CLEANUP_JOB] as const;

const queueOptions = {
  policy: "short",
  retryLimit: 2,
  retryDelay: 30,
  retryBackoff: true,
} as const;

const ensuredBosses = new WeakMap<object, Promise<void>>();

export type JobsBoss = Pick<PgBoss, "createQueue" | "send" | "work" | "schedule">;

export interface WorkerDeps {
  indexAlbum: (albumId: string, options: { mode: "full" | "incremental" }) => Promise<unknown>;
  markAlbumFailed: (albumId: string) => Promise<void>;
  warmAlbum: (albumId: string) => Promise<{ warmed: number; failed: number; skipped: number }>;
  runCleanup: () => Promise<CleanupResult>;
  enqueueWarm?: (albumId: string) => Promise<void>;
}

export async function ensureQueues(boss: Pick<PgBoss, "createQueue">): Promise<void> {
  let pending = ensuredBosses.get(boss);
  if (!pending) {
    pending = Promise.all(QUEUE_NAMES.map((name) => boss.createQueue(name, queueOptions)))
      .then(() => undefined)
      .catch((error) => {
        ensuredBosses.delete(boss);
        throw error;
      });
    ensuredBosses.set(boss, pending);
  }
  await pending;
}

export async function enqueueIndexAlbum(
  albumId: string,
  options: { mode?: "full" | "incremental" } = {},
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(
    INDEX_ALBUM_JOB,
    { albumId, mode: options.mode ?? "full" } satisfies IndexAlbumJobData,
    {
      // One pending index per album: a re-index replaces the previous queued run.
      singletonKey: albumId,
    },
  );
}

export async function enqueueWarmThumbnails(
  albumId: string,
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(
    WARM_THUMBNAILS_JOB,
    { albumId } satisfies WarmThumbnailsJobData,
    {
      // One pending warm per album: repeated index runs coalesce into a single queued warm.
      singletonKey: albumId,
    },
  );
}

export async function enqueueCleanup(
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(CLEANUP_JOB, {}, { singletonKey: CLEANUP_JOB });
}

export async function registerWorkers(boss: JobsBoss, deps: WorkerDeps): Promise<void> {
  await ensureQueues(boss);
  const enqueueWarm =
    deps.enqueueWarm ?? ((albumId: string) => enqueueWarmThumbnails(albumId, boss));

  await boss.work<IndexAlbumJobData>(INDEX_ALBUM_JOB, async (jobs: Job<IndexAlbumJobData>[]) => {
    for (const job of jobs) {
      try {
        await deps.indexAlbum(job.data.albumId, { mode: job.data.mode ?? "full" });
      } catch (error) {
        console.error(
          `[jobs] ${INDEX_ALBUM_JOB} (${job.id}) failed for album ${job.data.albumId}:`,
          error,
        );
        // Covers failures before indexAlbum runs, such as missing Drive credentials.
        await deps.markAlbumFailed(job.data.albumId).catch(() => {});
        throw error;
      }

      try {
        await enqueueWarm(job.data.albumId);
      } catch (error) {
        console.error(
          `[jobs] failed to enqueue ${WARM_THUMBNAILS_JOB} for album ${job.data.albumId}:`,
          error,
        );
      }
    }
  });

  await boss.work<WarmThumbnailsJobData>(
    WARM_THUMBNAILS_JOB,
    async (jobs: Job<WarmThumbnailsJobData>[]) => {
      for (const job of jobs) {
        try {
          const result = await deps.warmAlbum(job.data.albumId);
          if (result.failed > 0) {
            console.warn(
              `[jobs] ${WARM_THUMBNAILS_JOB} (${job.id}) finished for album ${job.data.albumId} with ${result.failed} failed photos (warmed=${result.warmed}, skipped=${result.skipped})`,
            );
          }
        } catch (error) {
          console.error(
            `[jobs] ${WARM_THUMBNAILS_JOB} (${job.id}) failed for album ${job.data.albumId}:`,
            error,
          );
          throw error;
        }
      }
    },
  );

  await boss.work<Record<string, never>>(
    CLEANUP_JOB,
    async (jobs: Job<Record<string, never>>[]) => {
      for (const job of jobs) {
        try {
          const result = await deps.runCleanup();
          console.info(
            `[jobs] ${CLEANUP_JOB} (${job.id}) complete: pruned ${result.viewEventsDeleted} view_events, ${result.downloadEventsDeleted} download_events (cutoff=${result.cutoff.toISOString()}), removed ${result.cacheFilesRemoved} cached thumbnails`,
          );
        } catch (error) {
          console.error(`[jobs] ${CLEANUP_JOB} (${job.id}) failed:`, error);
          throw error;
        }
      }
    },
  );

  await boss.schedule(CLEANUP_JOB, CLEANUP_CRON, {}, { tz: "UTC" });
}

/**
 * Registers the v1 workers in the app process. The dynamic imports break the
 * jobs -> albums -> jobs module cycle.
 */
export async function startWorkers(): Promise<void> {
  const boss = await getBoss();
  const [
    { getAlbumRepository },
    { indexAlbum },
    { warmAlbumThumbnails },
    { getAnalyticsCleanupRepository },
    { getOrganizationRepository },
    { enforceThumbCacheLimits, getDriveRuntime },
    { readStripMetadataFallback },
    { runCleanup },
  ] = await Promise.all([
    import("@/server/albums/runtime"),
    import("@/server/albums/indexing"),
    import("@/server/albums/warm"),
    import("@/server/analytics/runtime"),
    import("@/server/organizations/runtime"),
    import("@/server/drive"),
    import("@/server/drive/config"),
    import("./cleanup"),
  ]);

  const albumRepository = getAlbumRepository();
  const organizationRepository = getOrganizationRepository();
  const analyticsCleanup = getAnalyticsCleanupRepository();

  await registerWorkers(boss, {
    indexAlbum: (albumId, options) =>
      indexAlbum(
        albumId,
        {
          repository: albumRepository,
          drive: getDriveRuntime().client,
        },
        options,
      ),
    markAlbumFailed: (albumId) => albumRepository.setStatus(albumId, "failed"),
    warmAlbum: async (albumId) => {
      const org = await organizationRepository.get();
      const stripMetadata = org ? org.stripMetadata : readStripMetadataFallback();
      return warmAlbumThumbnails(
        albumId,
        {
          repository: albumRepository,
          cache: () => getDriveRuntime().cache,
        },
        { mode: stripMetadata ? "clean" : "raw" },
      );
    },
    runCleanup: () =>
      runCleanup({
        analytics: analyticsCleanup,
        enforceCacheLimits: enforceThumbCacheLimits,
      }),
  });
}
