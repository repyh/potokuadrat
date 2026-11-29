import "server-only";

import type { AlbumSummary } from "@/contracts/album";
import type {
  AlbumDetail,
  AlbumFolderInput,
  CreateAlbumInput,
  OrganizerStats,
  UpdateAlbumInput,
} from "@/contracts/admin";
import type { AlbumPhotosResponse } from "@/contracts/album";
import type { UserRole } from "@/contracts/team";
import { DriveError, parseDriveFolderInput, type DriveClient } from "@/server/drive/client";

import type { AlbumRepository, FolderInput } from "./repository";
import { createAlbumSlug } from "./slug";

export type AlbumActor = string | { userId: string; role: UserRole };

function resolveActor(actor: AlbumActor): { userId: string; isAdmin: boolean } {
  if (typeof actor === "string") {
    return { userId: actor, isAdmin: false };
  }
  return { userId: actor.userId, isAdmin: actor.role === "admin" };
}

export class AlbumValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlbumValidationError";
  }
}

export interface AlbumServiceDeps {
  repository: AlbumRepository;
  /** Resolved lazily because listing albums must not require Drive credentials. */
  drive: () => Pick<DriveClient, "getFolder">;
  enqueueIndex: (
    albumId: string,
    options?: { mode?: "full" | "incremental" },
  ) => Promise<void>;
}

export interface AlbumService {
  list(actor: AlbumActor): Promise<AlbumSummary[]>;
  stats(actor: AlbumActor): Promise<OrganizerStats>;
  create(actor: AlbumActor, input: CreateAlbumInput): Promise<AlbumSummary>;
  /** Returns null when the album is missing or inaccessible to the caller. */
  detail(actor: AlbumActor, albumId: string): Promise<AlbumDetail | null>;
  reindex(
    actor: AlbumActor,
    albumId: string,
    mode?: "full" | "incremental",
  ): Promise<boolean>;
  /** Returns null when the album is missing or inaccessible to the caller. */
  update(
    actor: AlbumActor,
    albumId: string,
    input: UpdateAlbumInput,
  ): Promise<AlbumDetail | null>;
  remove(actor: AlbumActor, albumId: string): Promise<boolean>;
  /** Visible photos in manual order; null when the album is missing or inaccessible. */
  photos(actor: AlbumActor, albumId: string): Promise<AlbumPhotosResponse | null>;
  /** Rewrites the manual order; null when the album is missing or inaccessible. */
  reorderPhotos(
    actor: AlbumActor,
    albumId: string,
    photoIds: string[],
  ): Promise<AlbumPhotosResponse | null>;
  /** Returns null when the album is missing or inaccessible to the caller. */
  setCover(
    actor: AlbumActor,
    albumId: string,
    photoId: string | null,
  ): Promise<AlbumDetail | null>;
}

export function createAlbumService(deps: AlbumServiceDeps): AlbumService {
  async function resolveFolders(items: AlbumFolderInput[]): Promise<FolderInput[]> {
    const seen = new Set<string>();
    const folders: FolderInput[] = [];

    for (const item of items) {
      const driveFolderId = parseDriveFolderInput(item.driveFolderId);
      if (!driveFolderId) {
        throw new AlbumValidationError("Enter a valid Drive folder link or id.");
      }
      if (seen.has(driveFolderId)) {
        continue;
      }
      seen.add(driveFolderId);

      let name = item.name?.trim();
      if (!name) {
        try {
          name = (await deps.drive().getFolder(driveFolderId)).name;
        } catch (error) {
          if (error instanceof DriveError) {
            throw new AlbumValidationError(
              `Folder ${driveFolderId} is not accessible to the service account.`,
            );
          }
          throw error;
        }
      }

      folders.push({
        driveFolderId,
        name,
        recursive: item.recursive ?? true,
      });
    }

    if (folders.length === 0) {
      throw new AlbumValidationError("Add at least one Drive folder.");
    }

    return folders;
  }

  function canAccessAlbum(actor: AlbumActor, albumOwnerUserId: string): boolean {
    const resolved = resolveActor(actor);
    return resolved.isAdmin || albumOwnerUserId === resolved.userId;
  }

  return {
    async list(actor) {
      const resolved = resolveActor(actor);
      return deps.repository.listAlbums(resolved.isAdmin ? null : resolved.userId);
    },

    async stats(actor) {
      const resolved = resolveActor(actor);
      return deps.repository.getOrganizerStats(resolved.isAdmin ? null : resolved.userId);
    },

    async create(actor, input) {
      const { userId } = resolveActor(actor);
      const folders = await resolveFolders(input.folders);
      const records = await deps.repository.ensureDriveFolders(userId, folders);

      const album = await deps.repository.createAlbum({
        ownerUserId: userId,
        title: input.title.trim(),
        slug: createAlbumSlug(input.title),
        folderIds: records.map((record) => record.id),
      });

      try {
        await deps.enqueueIndex(album.id, { mode: "full" });
      } catch (error) {
        await deps.repository.setStatus(album.id, "failed");
        throw error;
      }

      return album;
    },

    async detail(actor, albumId) {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return null;
      }
      return deps.repository.getAlbumDetail(albumId);
    },

    async reindex(actor, albumId, mode = "full") {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return false;
      }

      await deps.repository.setStatus(albumId, "indexing");
      await deps.enqueueIndex(albumId, { mode });
      return true;
    },

    async update(actor, albumId, input) {
      const resolved = resolveActor(actor);
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return null;
      }

      const title = input.title?.trim();
      if (input.title !== undefined && (!title || title.length < 2)) {
        throw new AlbumValidationError("Enter an album title.");
      }

      if (title !== undefined || input.branding !== undefined) {
        await deps.repository.updateAlbum(albumId, { title, branding: input.branding });
      }

      if (input.folders) {
        const folders = await resolveFolders(input.folders);
        const records = await deps.repository.ensureDriveFolders(resolved.userId, folders);
        await deps.repository.replaceFolders(
          albumId,
          records.map((record) => record.id),
        );
        await deps.repository.setStatus(albumId, "indexing");

        try {
          await deps.enqueueIndex(albumId, { mode: "full" });
        } catch (error) {
          await deps.repository.setStatus(albumId, "failed");
          throw error;
        }
      }

      return deps.repository.getAlbumDetail(albumId);
    },

    async remove(actor, albumId) {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return false;
      }

      await deps.repository.deleteAlbum(albumId);
      return true;
    },

    async photos(actor, albumId) {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return null;
      }
      return { photos: await deps.repository.listAlbumPhotos(albumId) };
    },

    async reorderPhotos(actor, albumId, photoIds) {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return null;
      }

      const current = await deps.repository.listAlbumPhotos(albumId);
      const order = new Set(photoIds);
      const known = new Set(current.map((photo) => photo.id));
      const matches =
        order.size === photoIds.length &&
        photoIds.length === current.length &&
        photoIds.every((id) => known.has(id));

      if (!matches) {
        throw new AlbumValidationError("The photo order does not match this album.");
      }

      await deps.repository.setPhotoOrder(albumId, photoIds);
      return { photos: await deps.repository.listAlbumPhotos(albumId) };
    },

    async setCover(actor, albumId, photoId) {
      const album = await deps.repository.getAlbum(albumId);
      if (!album || !canAccessAlbum(actor, album.ownerUserId)) {
        return null;
      }

      if (photoId !== null) {
        const photo = await deps.repository.findAlbumPhoto(albumId, photoId);
        if (!photo) {
          throw new AlbumValidationError("Choose a photo from this album.");
        }
      }

      await deps.repository.setCoverPhoto(albumId, photoId);
      return deps.repository.getAlbumDetail(albumId);
    },
  };
}
