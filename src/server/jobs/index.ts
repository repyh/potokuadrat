import "server-only";

import type { Job, PgBoss } from "pg-boss";

import { redactMailError } from "@/server/mail/redact";
import type {
  InviteEmailInput,
  MagicLinkEmailInput,
  SendMailResult,
  ShareEmailInput,
} from "@/server/mail";

import { getBoss } from "./boss";
import type { CleanupResult } from "./cleanup";

export const INDEX_ALBUM_JOB = "index-album";
export const WARM_THUMBNAILS_JOB = "warm-thumbnails";
export const CLEANUP_JOB = "cleanup";
export const CLEANUP_CRON = "0 3 * * *";

export const SEND_MAGIC_LINK_JOB = "send-magic-link";
export const SEND_SHARE_EMAIL_JOB = "send-share-email";
export const SEND_INVITE_JOB = "send-invite";

export interface IndexAlbumJobData {
  albumId: string;
  mode?: "full" | "incremental";
}

export interface WarmThumbnailsJobData {
  albumId: string;
}

export interface SendMagicLinkJobData extends MagicLinkEmailInput {
  shareId?: string;
  recipientId?: string;
}

export interface SendShareEmailJobData extends ShareEmailInput {
  shareId?: string;
}

export interface SendInviteJobData extends InviteEmailInput {
  invitationId?: string;
}

const SINGLETON_QUEUE_NAMES = [INDEX_ALBUM_JOB, WARM_THUMBNAILS_JOB, CLEANUP_JOB] as const;
const MAIL_QUEUE_NAMES = [SEND_MAGIC_LINK_JOB, SEND_SHARE_EMAIL_JOB, SEND_INVITE_JOB] as const;

const queueOptions = {
  policy: "short",
  retryLimit: 2,
  retryDelay: 30,
  retryBackoff: true,
} as const;

const mailQueueOptions = {
  policy: "standard",
  retryLimit: 3,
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
  sendMagicLink?: (data: SendMagicLinkJobData) => Promise<SendMailResult>;
  sendShareEmail?: (data: SendShareEmailJobData) => Promise<SendMailResult>;
  sendInvite?: (data: SendInviteJobData) => Promise<SendMailResult>;
}

export async function ensureQueues(boss: Pick<PgBoss, "createQueue">): Promise<void> {
  let pending = ensuredBosses.get(boss);
  if (!pending) {
    pending = Promise.all([
      ...SINGLETON_QUEUE_NAMES.map((name) => boss.createQueue(name, queueOptions)),
      ...MAIL_QUEUE_NAMES.map((name) => boss.createQueue(name, mailQueueOptions)),
    ])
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

export async function enqueueSendMagicLink(
  data: SendMagicLinkJobData,
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(SEND_MAGIC_LINK_JOB, data);
}

export async function enqueueSendShareEmail(
  data: SendShareEmailJobData,
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(SEND_SHARE_EMAIL_JOB, data);
}

export async function enqueueSendInvite(
  data: SendInviteJobData,
  boss?: Pick<PgBoss, "createQueue" | "send">,
): Promise<void> {
  const instance = boss ?? (await getBoss());
  await ensureQueues(instance);

  await instance.send(SEND_INVITE_JOB, data);
}

async function registerMailWorker<T extends object>(
  boss: JobsBoss,
  jobName: string,
  deliver: (data: T) => Promise<SendMailResult>,
): Promise<void> {
  await boss.work<T>(jobName, async (jobs: Job<T>[]) => {
    for (const job of jobs) {
      try {
        const result = await deliver(job.data);
        if (!result.sent) {
          console.warn(`[jobs] ${jobName} (${job.id}) skipped: SMTP is not configured`);
        }
      } catch (error) {
        console.error(`[jobs] ${jobName} (${job.id}) failed: ${redactMailError(error)}`);
        throw error;
      }
    }
  });
}

export async function registerWorkers(boss: JobsBoss, deps: WorkerDeps): Promise<void> {
  await ensureQueues(boss);
  const enqueueWarm =
    deps.enqueueWarm ?? ((albumId: string) => enqueueWarmThumbnails(albumId, boss));

  const sendMagicLink =
    deps.sendMagicLink ??
    (async (data: SendMagicLinkJobData) => {
      const { sendMagicLinkEmail } = await import("@/server/mail");
      return sendMagicLinkEmail(data);
    });
  const sendShareEmail =
    deps.sendShareEmail ??
    (async (data: SendShareEmailJobData) => {
      const { sendShareEmail: deliver } = await import("@/server/mail");
      return deliver(data);
    });
  const sendInvite =
    deps.sendInvite ??
    (async (data: SendInviteJobData) => {
      const { sendInviteEmail } = await import("@/server/mail");
      return sendInviteEmail(data);
    });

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
            `[jobs] ${CLEANUP_JOB} (${job.id}) complete: pruned ${result.viewEventsDeleted} view_events, ${result.downloadEventsDeleted} download_events (cutoff=${result.cutoff.toISOString()}), ${result.auditEventsDeleted} audit_events (auditCutoff=${result.auditCutoff.toISOString()}), removed ${result.cacheFilesRemoved} cached thumbnails`,
          );
        } catch (error) {
          console.error(`[jobs] ${CLEANUP_JOB} (${job.id}) failed:`, error);
          throw error;
        }
      }
    },
  );

  await registerMailWorker(boss, SEND_MAGIC_LINK_JOB, sendMagicLink);
  await registerMailWorker(boss, SEND_SHARE_EMAIL_JOB, sendShareEmail);
  await registerMailWorker(boss, SEND_INVITE_JOB, sendInvite);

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
    { getAuditRepository },
    { getOrganizationRepository },
    { enforceThumbCacheLimits, getDriveRuntime },
    { readStripMetadataFallback },
    { sendInviteEmail, sendMagicLinkEmail, sendShareEmail },
    { runCleanup },
  ] = await Promise.all([
    import("@/server/albums/runtime"),
    import("@/server/albums/indexing"),
    import("@/server/albums/warm"),
    import("@/server/analytics/runtime"),
    import("@/server/audit/runtime"),
    import("@/server/organizations/runtime"),
    import("@/server/drive"),
    import("@/server/drive/config"),
    import("@/server/mail"),
    import("./cleanup"),
  ]);

  const albumRepository = getAlbumRepository();
  const organizationRepository = getOrganizationRepository();
  const analyticsCleanup = getAnalyticsCleanupRepository();
  const auditRepository = getAuditRepository();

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
        audit: auditRepository,
        enforceCacheLimits: enforceThumbCacheLimits,
      }),
    sendMagicLink: (data) => sendMagicLinkEmail(data),
    sendShareEmail: (data) => sendShareEmail(data),
    sendInvite: (data) => sendInviteEmail(data),
  });
}
