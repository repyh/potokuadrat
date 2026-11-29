import "server-only";

import { THUMB_WIDTHS, type ThumbWidth } from "@/server/drive/client";
import { createLimiter } from "@/server/drive/limiter";
import { isSeedMedia } from "@/server/drive/seed-media";
import type { ThumbnailCache, ThumbMode } from "@/server/drive/thumb-cache";
import { formatThumbError, type PhotoThumbStatusUpdate } from "@/server/photos/thumb-status";

import type { AlbumRepository, WarmPhotoCursor } from "./repository";

export const WARM_THUMB_WIDTH: ThumbWidth = THUMB_WIDTHS[0];
export const DEFAULT_WARM_CONCURRENCY = 4;
export const DEFAULT_WARM_BATCH_SIZE = 100;

export interface WarmAlbumDeps {
  repository: Pick<AlbumRepository, "getAlbum" | "listPhotosForWarm" | "setPhotoThumbStatuses">;
  /** Accepts a factory so empty or seed-only albums never force Drive initialization. */
  cache: Pick<ThumbnailCache, "get"> | (() => Pick<ThumbnailCache, "get">);
}

export interface WarmAlbumOptions {
  mode?: ThumbMode;
  batchSize?: number;
  concurrency?: number;
}

export interface WarmAlbumResult {
  warmed: number;
  failed: number;
  skipped: number;
}

function positiveIntOrThrow(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer, received ${value}.`);
  }
  return value;
}

/**
 * Warms the 400px thumbnail cache for an album in bounded batches and concurrency.
 * Individual Drive/thumbnail failures mark that photo `failed` without failing the
 * remaining photos or the album.
 */
export async function warmAlbumThumbnails(
  albumId: string,
  deps: WarmAlbumDeps,
  options: WarmAlbumOptions = {},
): Promise<WarmAlbumResult> {
  const mode = options.mode ?? "clean";
  const batchSize = positiveIntOrThrow(
    options.batchSize ?? DEFAULT_WARM_BATCH_SIZE,
    "Warm batch size",
  );
  const limiter = createLimiter(
    positiveIntOrThrow(options.concurrency ?? DEFAULT_WARM_CONCURRENCY, "Warm concurrency"),
  );

  const album = await deps.repository.getAlbum(albumId);
  if (!album) {
    return { warmed: 0, failed: 0, skipped: 0 };
  }

  let cacheInstance: Pick<ThumbnailCache, "get"> | null = null;
  const resolveCache = (): Pick<ThumbnailCache, "get"> => {
    if (!cacheInstance) {
      cacheInstance = typeof deps.cache === "function" ? deps.cache() : deps.cache;
    }
    return cacheInstance;
  };

  let after: WarmPhotoCursor | null = null;
  let warmed = 0;
  let failed = 0;
  let skipped = 0;

  for (;;) {
    const batch = await deps.repository.listPhotosForWarm(albumId, {
      after,
      limit: batchSize,
    });

    if (batch.length === 0) {
      break;
    }

    const hasDrivePhotos = batch.some((photo) => !isSeedMedia(photo.driveFileId));
    const cache = hasDrivePhotos ? resolveCache() : null;
    const updates: PhotoThumbStatusUpdate[] = [];

    await Promise.all(
      batch.map((photo) =>
        limiter(async () => {
          if (isSeedMedia(photo.driveFileId)) {
            skipped += 1;
            if (photo.thumbStatus !== "ready") {
              updates.push({ photoId: photo.id, status: "ready", error: null });
            }
            return;
          }

          try {
            await cache!.get(
              { id: photo.driveFileId, thumbnailLink: null },
              WARM_THUMB_WIDTH,
              mode,
            );
            warmed += 1;
            if (photo.thumbStatus !== "ready") {
              updates.push({ photoId: photo.id, status: "ready", error: null });
            }
          } catch (error) {
            failed += 1;
            updates.push({
              photoId: photo.id,
              status: "failed",
              error: formatThumbError(error),
            });
          }
        }),
      ),
    );

    if (updates.length > 0) {
      await deps.repository.setPhotoThumbStatuses(updates);
    }

    if (batch.length < batchSize) {
      break;
    }

    const last = batch[batch.length - 1];
    after = { sortIndex: last.sortIndex, id: last.id };
  }

  return { warmed, failed, skipped };
}
