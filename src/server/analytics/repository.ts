import "server-only";

import { lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DownloadQuality } from "@/contracts/share";
import * as schema from "@/server/db/schema";
import { downloadEvents, viewEvents } from "@/server/db/schema";

export interface ViewEventRecord {
  shareId: string;
  /** Null for gallery page views; set for per-photo lightbox views. */
  photoId?: string | null;
  /** Hash of address and day; the raw address is never stored. */
  visitorHash: string;
  at: Date;
}

export interface DownloadEventRecord {
  shareId: string;
  /** Null for ZIP archives; set for single-photo downloads. */
  photoId: string | null;
  quality: DownloadQuality;
  /** Hash of address and day; the raw address is never stored. */
  visitorHash: string;
  at: Date;
}

export interface AnalyticsEventRepository {
  recordView(event: ViewEventRecord): Promise<void>;
  recordDownload(event: DownloadEventRecord): Promise<void>;
}

export interface AnalyticsPruneResult {
  viewEventsDeleted: number;
  downloadEventsDeleted: number;
}

export interface AnalyticsCleanupRepository {
  pruneOlderThan(cutoff: Date): Promise<AnalyticsPruneResult>;
}

export function createDrizzleAnalyticsEventRepository(
  db: NodePgDatabase<typeof schema>,
): AnalyticsEventRepository {
  return {
    async recordView({ shareId, photoId = null, visitorHash, at }) {
      await db.insert(viewEvents).values({
        shareId,
        photoId,
        visitorHash,
        createdAt: at,
      });
    },

    async recordDownload({ shareId, photoId, quality, visitorHash, at }) {
      await db.insert(downloadEvents).values({
        shareId,
        photoId,
        quality,
        visitorHash,
        createdAt: at,
      });
    },
  };
}

export function createDrizzleAnalyticsCleanupRepository(
  db: NodePgDatabase<typeof schema>,
): AnalyticsCleanupRepository {
  return {
    async pruneOlderThan(cutoff) {
      return db.transaction(async (tx) => {
        const deletedViews = await tx
          .delete(viewEvents)
          .where(lt(viewEvents.createdAt, cutoff));
        const deletedDownloads = await tx
          .delete(downloadEvents)
          .where(lt(downloadEvents.createdAt, cutoff));

        return {
          viewEventsDeleted: deletedViews.rowCount ?? 0,
          downloadEventsDeleted: deletedDownloads.rowCount ?? 0,
        };
      });
    },
  };
}
