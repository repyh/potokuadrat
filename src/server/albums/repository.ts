import "server-only";

import { and, asc, count, desc, eq, gt, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type {
  AlbumIndexProgress,
  AlbumStatus,
  AlbumSummary,
  Photo,
  ThumbStatus,
} from "@/contracts/album";
import type { AlbumDetail, AlbumFolderSummary, OrganizerStats } from "@/contracts/admin";
import type { BrandingOverride } from "@/contracts/branding";
import { orientationFor } from "@/server/photos/orientation";
import {
  updatePhotoThumbStatus,
  updatePhotoThumbStatuses,
  type PhotoThumbStatusUpdate,
} from "@/server/photos/thumb-status";
import * as schema from "@/server/db/schema";
import { albumFolders, albums, driveFolders, photos, shares } from "@/server/db/schema";

export interface AlbumRecord {
  id: string;
  title: string;
  slug: string;
  ownerUserId: string;
  status: AlbumStatus;
}

export interface AlbumFolderRecord {
  id: string;
  driveFolderId: string;
  name: string;
  recursive: boolean;
  lastIndexedAt: Date | null;
}

export interface FolderInput {
  driveFolderId: string;
  name: string;
  recursive: boolean;
}

export interface IndexedPhoto {
  driveFileId: string;
  name: string;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  takenAt: Date | null;
  driveModifiedAt: Date | null;
  sortIndex: number;
}

export interface CreateAlbumRecordInput {
  ownerUserId: string;
  title: string;
  slug: string;
  /** Local drive_folders ids. */
  folderIds: string[];
}

export interface WarmPhotoCandidate {
  id: string;
  driveFileId: string;
  thumbStatus: ThumbStatus;
  sortIndex: number;
}

export interface WarmPhotoCursor {
  sortIndex: number;
  id: string;
}

export interface AlbumRepository {
  ensureDriveFolders(ownerUserId: string, folders: FolderInput[]): Promise<AlbumFolderRecord[]>;
  createAlbum(input: CreateAlbumRecordInput): Promise<AlbumSummary>;
  /** Pass `null` or `undefined` to list all albums across all owners (admin view). */
  listAlbums(ownerUserId?: string | null): Promise<AlbumSummary[]>;
  /** Dashboard counters for one organizer, or all organizers when `ownerUserId` is null/undefined. */
  getOrganizerStats(ownerUserId?: string | null): Promise<OrganizerStats>;
  getAlbum(albumId: string): Promise<AlbumRecord | null>;
  getAlbumFolders(albumId: string): Promise<AlbumFolderRecord[]>;
  getAlbumDetail(albumId: string): Promise<AlbumDetail | null>;
  /** Visible photos in manual order. */
  listAlbumPhotos(albumId: string): Promise<Photo[]>;
  /** Rewrites sort_index from the given order; ids are validated by the service. */
  setPhotoOrder(albumId: string, photoIds: string[]): Promise<void>;
  setStatus(albumId: string, status: AlbumStatus): Promise<void>;
  updateAlbum(
    albumId: string,
    patch: { title?: string; branding?: BrandingOverride | null },
  ): Promise<void>;
  /** Replaces the album's folder set with local `drive_folders` ids. */
  replaceFolders(albumId: string, folderIds: string[]): Promise<void>;
  deleteAlbum(albumId: string): Promise<void>;
  setCoverPhoto(albumId: string, photoId: string | null): Promise<void>;
  /** Returns the photo only when it belongs to the album and is not tombstoned. */
  findAlbumPhoto(albumId: string, photoId: string): Promise<{ id: string } | null>;
  findAlbumPhotoMedia(
    albumId: string,
    photoId: string,
  ): Promise<{ id: string; driveFileId: string; name: string; thumbStatus: ThumbStatus } | null>;
  setPhotoThumbStatus(photoId: string, status: ThumbStatus, error?: string | null): Promise<void>;
  setPhotoThumbStatuses(updates: readonly PhotoThumbStatusUpdate[]): Promise<void>;
  /**
   * Keyset-paginated candidates for background thumbnail warming: non-missing photos
   * with `pending` or `ready` status, ordered deterministically by `(sortIndex, id)`.
   */
  listPhotosForWarm(
    albumId: string,
    options?: { after?: WarmPhotoCursor | null; limit?: number },
  ): Promise<WarmPhotoCandidate[]>;
  markFoldersIndexed(folderIds: string[], at: Date): Promise<void>;
  upsertPhotos(albumId: string, rows: IndexedPhoto[]): Promise<void>;
  markMissingPhotos(albumId: string, seenDriveFileIds: string[]): Promise<number>;
  countProgress(albumId: string): Promise<AlbumIndexProgress>;
}

type Database = NodePgDatabase<typeof schema>;

const UPSERT_CHUNK = 200;

function toSummary(
  row: {
    id: string;
    slug: string;
    title: string;
    status: AlbumStatus;
    coverPhotoId: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  counts: { photoCount: number; readyPhotoCount: number; shareCount: number },
): AlbumSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    coverPhotoId: row.coverPhotoId,
    photoCount: counts.photoCount,
    readyPhotoCount: counts.readyPhotoCount,
    shareCount: counts.shareCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createDrizzleAlbumRepository(db: Database): AlbumRepository {
  async function countProgress(albumId: string): Promise<AlbumIndexProgress> {
    const [row] = await db
      .select({
        total: count(),
        ready: sql<number>`count(*) filter (where ${photos.thumbStatus} = 'ready' and ${photos.missingAt} is null)`.mapWith(
          Number,
        ),
        pending: sql<number>`count(*) filter (where ${photos.thumbStatus} = 'pending' and ${photos.missingAt} is null)`.mapWith(
          Number,
        ),
        failed: sql<number>`count(*) filter (where ${photos.thumbStatus} = 'failed' and ${photos.missingAt} is null)`.mapWith(
          Number,
        ),
        missing: sql<number>`count(*) filter (where ${photos.missingAt} is not null)`.mapWith(Number),
      })
      .from(photos)
      .where(eq(photos.albumId, albumId));

    return {
      total: Number(row?.total ?? 0),
      ready: row?.ready ?? 0,
      pending: row?.pending ?? 0,
      failed: row?.failed ?? 0,
      missing: row?.missing ?? 0,
    };
  }

  async function getAlbum(albumId: string): Promise<AlbumRecord | null> {
    const [row] = await db
      .select({
        id: albums.id,
        title: albums.title,
        slug: albums.slug,
        ownerUserId: albums.ownerUserId,
        status: albums.status,
      })
      .from(albums)
      .where(eq(albums.id, albumId))
      .limit(1);

    return row ?? null;
  }

  async function getAlbumFolders(albumId: string): Promise<AlbumFolderRecord[]> {
    return db
      .select({
        id: driveFolders.id,
        driveFolderId: driveFolders.driveFolderId,
        name: driveFolders.name,
        recursive: driveFolders.recursive,
        lastIndexedAt: driveFolders.lastIndexedAt,
      })
      .from(albumFolders)
      .innerJoin(driveFolders, eq(albumFolders.driveFolderId, driveFolders.id))
      .where(eq(albumFolders.albumId, albumId))
      .orderBy(asc(albumFolders.position), asc(driveFolders.name));
  }

  return {
    async ensureDriveFolders(ownerUserId, folders) {
      if (folders.length === 0) {
        return [];
      }

      await db
        .insert(driveFolders)
        .values(
          folders.map((folder) => ({
            driveFolderId: folder.driveFolderId,
            name: folder.name,
            ownerUserId,
            recursive: folder.recursive,
          })),
        )
        .onConflictDoUpdate({
          target: driveFolders.driveFolderId,
          set: {
            name: sql`excluded.name`,
            recursive: sql`excluded.recursive`,
            updatedAt: sql`now()`,
          },
        });

      const rows = await db
        .select({
          id: driveFolders.id,
          driveFolderId: driveFolders.driveFolderId,
          name: driveFolders.name,
          recursive: driveFolders.recursive,
          lastIndexedAt: driveFolders.lastIndexedAt,
        })
        .from(driveFolders)
        .where(
          inArray(
            driveFolders.driveFolderId,
            folders.map((folder) => folder.driveFolderId),
          ),
        );

      const byDriveId = new Map(rows.map((row) => [row.driveFolderId, row]));
      return folders
        .map((folder) => byDriveId.get(folder.driveFolderId))
        .filter((row): row is AlbumFolderRecord => Boolean(row));
    },

    async createAlbum(input) {
      return db.transaction(async (tx) => {
        const [album] = await tx
          .insert(albums)
          .values({
            ownerUserId: input.ownerUserId,
            title: input.title,
            slug: input.slug,
            status: "indexing",
          })
          .returning();

        if (input.folderIds.length > 0) {
          await tx.insert(albumFolders).values(
            input.folderIds.map((driveFolderId, position) => ({
              albumId: album.id,
              driveFolderId,
              position,
            })),
          );
        }

        return toSummary(album, { photoCount: 0, readyPhotoCount: 0, shareCount: 0 });
      });
    },

    async listAlbums(ownerUserId) {
      const baseQuery = db
        .select({
          id: albums.id,
          slug: albums.slug,
          title: albums.title,
          status: albums.status,
          coverPhotoId: albums.coverPhotoId,
          createdAt: albums.createdAt,
          updatedAt: albums.updatedAt,
          value: count(photos.id),
          readyCount:
            sql<number>`count(*) filter (where ${photos.thumbStatus} = 'ready' and ${photos.missingAt} is null)`.mapWith(
              Number,
            ),
          shareCount:
            sql<number>`(select count(*) from shares s where s.album_id = ${albums.id})`.mapWith(
              Number,
            ),
        })
        .from(albums)
        .leftJoin(photos, eq(photos.albumId, albums.id));

      const rows = await (ownerUserId ? baseQuery.where(eq(albums.ownerUserId, ownerUserId)) : baseQuery)
        .groupBy(albums.id)
        .orderBy(desc(albums.createdAt));

      return rows.map((row) =>
        toSummary(row, {
          photoCount: Number(row.value),
          readyPhotoCount: row.readyCount,
          shareCount: row.shareCount,
        }),
      );
    },

    async getOrganizerStats(ownerUserId) {
      const albumQuery = db
        .select({
          albumCount: count(),
          indexingAlbumCount:
            sql<number>`count(*) filter (where ${albums.status} = 'indexing')`.mapWith(Number),
        })
        .from(albums);

      const shareQuery = db
        .select({
          shareCount: count(),
          expiringShareCount:
            sql<number>`count(*) filter (
              where ${shares.revokedAt} is null
                and ${shares.expiresAt} is not null
                and ${shares.expiresAt} > now()
                and ${shares.expiresAt} <= now() + interval '7 days'
            )`.mapWith(Number),
        })
        .from(shares)
        .innerJoin(albums, eq(shares.albumId, albums.id));

      const photoQuery = db
        .select({
          indexedPhotoCount:
            sql<number>`count(*) filter (where ${photos.thumbStatus} = 'ready' and ${photos.missingAt} is null)`.mapWith(
              Number,
            ),
          failedPhotoCount:
            sql<number>`count(*) filter (where ${photos.thumbStatus} = 'failed' and ${photos.missingAt} is null)`.mapWith(
              Number,
            ),
        })
        .from(photos)
        .innerJoin(albums, eq(photos.albumId, albums.id));

      const driveQuery = db
        .select({
          lastIndexedAt: sql<string | null>`max(${driveFolders.lastIndexedAt})`,
        })
        .from(driveFolders);

      const [albumRow, shareRow, photoRow, driveRow] = await Promise.all([
        ownerUserId ? albumQuery.where(eq(albums.ownerUserId, ownerUserId)) : albumQuery,
        ownerUserId ? shareQuery.where(eq(albums.ownerUserId, ownerUserId)) : shareQuery,
        ownerUserId ? photoQuery.where(eq(albums.ownerUserId, ownerUserId)) : photoQuery,
        ownerUserId ? driveQuery.where(eq(driveFolders.ownerUserId, ownerUserId)) : driveQuery,
      ]);

      return {
        albumCount: Number(albumRow[0]?.albumCount ?? 0),
        indexingAlbumCount: albumRow[0]?.indexingAlbumCount ?? 0,
        shareCount: Number(shareRow[0]?.shareCount ?? 0),
        expiringShareCount: shareRow[0]?.expiringShareCount ?? 0,
        indexedPhotoCount: photoRow[0]?.indexedPhotoCount ?? 0,
        failedPhotoCount: photoRow[0]?.failedPhotoCount ?? 0,
        lastIndexedAt: driveRow[0]?.lastIndexedAt
          ? new Date(driveRow[0].lastIndexedAt).toISOString()
          : null,
      };
    },

    getAlbum,
    getAlbumFolders,

    async getAlbumDetail(albumId) {
      const album = await getAlbum(albumId);
      if (!album) {
        return null;
      }

      const [summary, folders, progress] = await Promise.all([
        db
          .select({
            id: albums.id,
            slug: albums.slug,
            title: albums.title,
            status: albums.status,
            coverPhotoId: albums.coverPhotoId,
            createdAt: albums.createdAt,
            updatedAt: albums.updatedAt,
            shareCount:
              sql<number>`(select count(*) from shares s where s.album_id = ${albums.id})`.mapWith(
                Number,
              ),
          })
          .from(albums)
          .where(eq(albums.id, albumId))
          .limit(1)
          .then((rows) => rows[0]),
        getAlbumFolders(albumId),
        countProgress(albumId),
      ]);

      if (!summary) {
        return null;
      }

      return {
        album: toSummary(summary, {
          photoCount: progress.total,
          readyPhotoCount: progress.ready,
          shareCount: summary.shareCount,
        }),
        folders: folders.map<AlbumFolderSummary>((folder) => ({
          id: folder.id,
          driveFolderId: folder.driveFolderId,
          name: folder.name,
          recursive: folder.recursive,
        })),
        progress,
      };
    },

    async listAlbumPhotos(albumId) {
      const rows = await db
        .select({
          id: photos.id,
          name: photos.name,
          width: photos.width,
          height: photos.height,
          bytes: photos.bytes,
          thumbStatus: photos.thumbStatus,
          takenAt: photos.takenAt,
          sortIndex: photos.sortIndex,
        })
        .from(photos)
        .where(and(eq(photos.albumId, albumId), isNull(photos.missingAt)))
        .orderBy(asc(photos.sortIndex), asc(photos.id));

      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        width: row.width,
        height: row.height,
        bytes: row.bytes,
        orientation: orientationFor(row.width, row.height),
        thumbStatus: row.thumbStatus,
        takenAt: row.takenAt ? row.takenAt.toISOString() : null,
        sortIndex: row.sortIndex,
      }));
    },

    async setPhotoOrder(albumId, photoIds) {
      if (photoIds.length === 0) {
        return;
      }

      await db.transaction(async (tx) => {
        const at = new Date();
        for (const [index, photoId] of photoIds.entries()) {
          await tx
            .update(photos)
            .set({ sortIndex: index, updatedAt: at })
            .where(and(eq(photos.id, photoId), eq(photos.albumId, albumId)));
        }
      });
    },

    async markFoldersIndexed(folderIds, at) {
      if (folderIds.length === 0) {
        return;
      }

      await db
        .update(driveFolders)
        .set({ lastIndexedAt: at, updatedAt: at })
        .where(inArray(driveFolders.id, folderIds));
    },

    async setStatus(albumId, status) {
      await db
        .update(albums)
        .set({ status, updatedAt: new Date() })
        .where(eq(albums.id, albumId));
    },

    async updateAlbum(albumId, patch) {
      const values: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.title !== undefined) {
        values.title = patch.title;
      }
      if (patch.branding !== undefined) {
        values.branding = patch.branding;
      }

      await db.update(albums).set(values).where(eq(albums.id, albumId));
    },

    async replaceFolders(albumId, folderIds) {
      await db.transaction(async (tx) => {
        await tx.delete(albumFolders).where(eq(albumFolders.albumId, albumId));

        if (folderIds.length > 0) {
          await tx.insert(albumFolders).values(
            folderIds.map((driveFolderId, position) => ({
              albumId,
              driveFolderId,
              position,
            })),
          );
        }
      });
    },

    async deleteAlbum(albumId) {
      await db.delete(albums).where(eq(albums.id, albumId));
    },

    async setCoverPhoto(albumId, photoId) {
      await db
        .update(albums)
        .set({ coverPhotoId: photoId, updatedAt: new Date() })
        .where(eq(albums.id, albumId));
    },

    async findAlbumPhoto(albumId, photoId) {
      const [row] = await db
        .select({ id: photos.id })
        .from(photos)
        .where(
          and(
            eq(photos.id, photoId),
            eq(photos.albumId, albumId),
            isNull(photos.missingAt),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async findAlbumPhotoMedia(albumId, photoId) {
      const [row] = await db
        .select({
          id: photos.id,
          driveFileId: photos.driveFileId,
          name: photos.name,
          thumbStatus: photos.thumbStatus,
        })
        .from(photos)
        .where(
          and(
            eq(photos.id, photoId),
            eq(photos.albumId, albumId),
            isNull(photos.missingAt),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async setPhotoThumbStatus(photoId, status, error = null) {
      await updatePhotoThumbStatus(db, photoId, status, error);
    },

    async setPhotoThumbStatuses(updates) {
      await updatePhotoThumbStatuses(db, updates);
    },

    async listPhotosForWarm(albumId, options = {}) {
      const limit = options.limit ?? 100;
      if (limit <= 0) {
        return [];
      }

      const conditions = [
        eq(photos.albumId, albumId),
        isNull(photos.missingAt),
        inArray(photos.thumbStatus, ["pending", "ready"]),
      ];

      if (options.after) {
        const { sortIndex, id } = options.after;
        const cursorFilter = or(
          gt(photos.sortIndex, sortIndex),
          and(eq(photos.sortIndex, sortIndex), gt(photos.id, id)),
        );
        if (cursorFilter) {
          conditions.push(cursorFilter);
        }
      }

      return db
        .select({
          id: photos.id,
          driveFileId: photos.driveFileId,
          thumbStatus: photos.thumbStatus,
          sortIndex: photos.sortIndex,
        })
        .from(photos)
        .where(and(...conditions))
        .orderBy(asc(photos.sortIndex), asc(photos.id))
        .limit(limit);
    },

    async upsertPhotos(albumId, rows) {
      if (rows.length === 0) {
        return;
      }

      await db.transaction(async (tx) => {
        // Serialize concurrent upserts for the same album so MAX(sort_index) cannot race.
        await tx
          .select({ id: albums.id })
          .from(albums)
          .where(eq(albums.id, albumId))
          .for("update");

        const existingRows = await tx
          .select({
            driveFileId: photos.driveFileId,
            sortIndex: photos.sortIndex,
          })
          .from(photos)
          .where(eq(photos.albumId, albumId));

        const existingIds = new Set(existingRows.map((row) => row.driveFileId));
        let nextSortIndex =
          existingRows.reduce((max, row) => Math.max(max, row.sortIndex), -1) + 1;

        const resolvedRows = rows.map((row) => {
          if (existingIds.has(row.driveFileId)) {
            return row;
          }
          existingIds.add(row.driveFileId);
          return {
            ...row,
            sortIndex: nextSortIndex++,
          };
        });

        for (let start = 0; start < resolvedRows.length; start += UPSERT_CHUNK) {
          const chunk = resolvedRows.slice(start, start + UPSERT_CHUNK);
          await tx
            .insert(photos)
            .values(chunk.map((row) => ({ albumId, ...row })))
            .onConflictDoUpdate({
              target: [photos.albumId, photos.driveFileId],
              set: {
                name: sql`excluded.name`,
                mimeType: sql`excluded.mime_type`,
                width: sql`excluded.width`,
                height: sql`excluded.height`,
                bytes: sql`excluded.bytes`,
                takenAt: sql`excluded.taken_at`,
                driveModifiedAt: sql`excluded.drive_modified_at`,
                // Preserve manual sort_index for existing/reappearing photos.
                missingAt: sql`null`,
                updatedAt: sql`now()`,
              },
            });
        }
      });
    },

    async markMissingPhotos(albumId, seenDriveFileIds) {
      const filter =
        seenDriveFileIds.length === 0
          ? and(eq(photos.albumId, albumId), isNull(photos.missingAt))
          : and(
              eq(photos.albumId, albumId),
              isNull(photos.missingAt),
              notInArray(photos.driveFileId, seenDriveFileIds),
            );

      const rows = await db
        .update(photos)
        .set({ missingAt: new Date(), updatedAt: new Date() })
        .where(filter)
        .returning({ id: photos.id });

      return rows.length;
    },

    countProgress,
  };
}
