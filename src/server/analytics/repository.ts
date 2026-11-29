import "server-only";

import { lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import * as schema from "@/server/db/schema";
import { downloadEvents, viewEvents } from "@/server/db/schema";

export interface ViewEventRecord {
  shareId: string;
  /** Hash of address and day; the raw address is never stored. */
  visitorHash: string;
  at: Date;
}

export interface ViewEventRepository {
  record(event: ViewEventRecord): Promise<void>;
}

export interface AnalyticsPruneResult {
  viewEventsDeleted: number;
  downloadEventsDeleted: number;
}

export interface AnalyticsCleanupRepository {
  pruneOlderThan(cutoff: Date): Promise<AnalyticsPruneResult>;
}

export function createDrizzleViewEventRepository(
  db: NodePgDatabase<typeof schema>,
): ViewEventRepository {
  return {
    async record({ shareId, visitorHash, at }) {
      await db.insert(viewEvents).values({ shareId, visitorHash, createdAt: at });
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
