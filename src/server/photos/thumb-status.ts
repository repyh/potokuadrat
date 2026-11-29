import "server-only";

import { and, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { ThumbStatus } from "@/contracts/album";
import * as schema from "@/server/db/schema";
import { photos } from "@/server/db/schema";

type Database = NodePgDatabase<typeof schema>;

export interface PhotoThumbStatusUpdate {
  photoId: string;
  status: ThumbStatus;
  error?: string | null;
}

export interface PhotoThumbStatusWriter {
  setPhotoThumbStatus(photoId: string, status: ThumbStatus, error?: string | null): Promise<void>;
}

const MAX_THUMB_ERROR_LENGTH = 500;
const STATUS_BATCH_CHUNK = 500;

/** Normalizes an upstream failure into a concise single-line message for `photos.error`. */
export function formatThumbError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "Thumbnail unavailable.");
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "Thumbnail unavailable.";
  }
  return normalized.length > MAX_THUMB_ERROR_LENGTH
    ? `${normalized.slice(0, MAX_THUMB_ERROR_LENGTH - 3)}...`
    : normalized;
}

/** Persists a thumbnail status transition without failing the HTTP response if the DB write errors. */
export async function recordPhotoThumbStatus(
  writer: PhotoThumbStatusWriter,
  photoId: string,
  status: ThumbStatus,
  error: string | null,
  logPrefix: string,
): Promise<void> {
  try {
    await writer.setPhotoThumbStatus(photoId, status, error);
  } catch (dbError) {
    console.error(`${logPrefix} failed to persist photo thumb status:`, dbError);
  }
}

/**
 * Transitions a photo's thumbnail state. `"ready"` always clears `photos.error` and skips
 * the write when the row is already `"ready"` with no error.
 */
export async function updatePhotoThumbStatus(
  db: Database,
  photoId: string,
  status: ThumbStatus,
  error: string | null = null,
): Promise<void> {
  const nextError = status === "ready" ? null : error;

  if (status === "ready") {
    await db
      .update(photos)
      .set({
        thumbStatus: "ready",
        error: null,
        updatedAt: new Date(),
      })
      .where(and(eq(photos.id, photoId), or(ne(photos.thumbStatus, "ready"), isNotNull(photos.error))));
    return;
  }

  await db
    .update(photos)
    .set({
      thumbStatus: status,
      error: nextError,
      updatedAt: new Date(),
    })
    .where(eq(photos.id, photoId));
}

/**
 * Batch variant for background thumbnail warming jobs. Runs updates inside one transaction
 * and deduplicates repeated photo ids (last status wins).
 */
export async function updatePhotoThumbStatuses(
  db: Database,
  updates: readonly PhotoThumbStatusUpdate[],
): Promise<void> {
  if (updates.length === 0) {
    return;
  }

  const deduped = new Map<string, PhotoThumbStatusUpdate>();
  for (const update of updates) {
    deduped.set(update.photoId, update);
  }

  const readyIds: string[] = [];
  const otherUpdates: PhotoThumbStatusUpdate[] = [];
  for (const update of deduped.values()) {
    if (update.status === "ready") {
      readyIds.push(update.photoId);
    } else {
      otherUpdates.push(update);
    }
  }

  await db.transaction(async (tx) => {
    const now = new Date();

    for (let start = 0; start < readyIds.length; start += STATUS_BATCH_CHUNK) {
      const chunk = readyIds.slice(start, start + STATUS_BATCH_CHUNK);
      await tx
        .update(photos)
        .set({
          thumbStatus: "ready",
          error: null,
          updatedAt: now,
        })
        .where(
          and(
            inArray(photos.id, chunk),
            or(ne(photos.thumbStatus, "ready"), isNotNull(photos.error)),
          ),
        );
    }

    for (const update of otherUpdates) {
      await tx
        .update(photos)
        .set({
          thumbStatus: update.status,
          error: update.error ?? null,
          updatedAt: now,
        })
        .where(eq(photos.id, update.photoId));
    }
  });
}
