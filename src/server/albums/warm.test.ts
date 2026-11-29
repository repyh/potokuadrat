import { describe, expect, it, vi } from "vitest";

import type { ThumbStatus } from "@/contracts/album";
import type { ThumbnailCache } from "@/server/drive/thumb-cache";

import type { AlbumRepository, WarmPhotoCandidate, WarmPhotoCursor } from "./repository";
import { warmAlbumThumbnails } from "./warm";

function makeCandidate(
  index: number,
  overrides: Partial<WarmPhotoCandidate> = {},
): WarmPhotoCandidate {
  return {
    id: `photo-${index}`,
    driveFileId: `driveFile0000${index}`,
    thumbStatus: "pending",
    sortIndex: index,
    ...overrides,
  };
}

function makeFakeRepo(
  items: WarmPhotoCandidate[],
  albumExists = true,
): {
  repo: Pick<AlbumRepository, "getAlbum" | "listPhotosForWarm" | "setPhotoThumbStatuses">;
  listPhotosForWarm: ReturnType<typeof vi.fn>;
  setPhotoThumbStatuses: ReturnType<typeof vi.fn>;
} {
  const listPhotosForWarm = vi.fn(
    async (_albumId: string, options: { after?: WarmPhotoCursor | null; limit?: number } = {}) => {
      const limit = options.limit ?? 100;
      const filtered = items
        .filter((item) => item.thumbStatus === "pending" || item.thumbStatus === "ready")
        .sort((a, b) => a.sortIndex - b.sortIndex || a.id.localeCompare(b.id))
        .filter((item) => {
          if (!options.after) {
            return true;
          }
          return (
            item.sortIndex > options.after.sortIndex ||
            (item.sortIndex === options.after.sortIndex && item.id > options.after.id)
          );
        });
      return filtered.slice(0, limit);
    },
  );

  const setPhotoThumbStatuses = vi.fn(async () => {});
  const getAlbum = vi.fn(async () =>
    albumExists
      ? {
          id: "album-1",
          title: "Album",
          slug: "album",
          ownerUserId: "user-1",
          status: "ready" as const,
        }
      : null,
  );

  return {
    repo: { getAlbum, listPhotosForWarm, setPhotoThumbStatuses },
    listPhotosForWarm,
    setPhotoThumbStatuses,
  };
}

function makeCache(
  impl?: Pick<ThumbnailCache, "get">["get"],
): { cache: Pick<ThumbnailCache, "get">; get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(
    impl ??
      (async () => ({
        body: Buffer.from("jpg"),
        etag: '"clean-3-0123456789abcdef"',
        contentType: "image/jpeg" as const,
        file: "/tmp/thumb.jpg",
        fromCache: false,
      })),
  );
  return { cache: { get }, get };
}

describe("warmAlbumThumbnails", () => {
  it("warms 400px thumbnails in keyset batches and updates statuses per batch", async () => {
    const items = [
      makeCandidate(0),
      makeCandidate(1),
      makeCandidate(2),
      makeCandidate(3),
      makeCandidate(4),
    ];
    const { repo, listPhotosForWarm, setPhotoThumbStatuses } = makeFakeRepo(items);
    const { cache, get } = makeCache();

    const result = await warmAlbumThumbnails("album-1", { repository: repo, cache }, {
      mode: "raw",
      batchSize: 2,
      concurrency: 2,
    });

    expect(result).toEqual({ warmed: 5, failed: 0, skipped: 0 });
    expect(listPhotosForWarm).toHaveBeenCalledTimes(3);
    expect(listPhotosForWarm).toHaveBeenNthCalledWith(1, "album-1", { after: null, limit: 2 });
    expect(listPhotosForWarm).toHaveBeenNthCalledWith(2, "album-1", {
      after: { sortIndex: 1, id: "photo-1" },
      limit: 2,
    });
    expect(listPhotosForWarm).toHaveBeenNthCalledWith(3, "album-1", {
      after: { sortIndex: 3, id: "photo-3" },
      limit: 2,
    });

    expect(get).toHaveBeenCalledTimes(5);
    for (const item of items) {
      expect(get).toHaveBeenCalledWith(
        { id: item.driveFileId, thumbnailLink: null },
        400,
        "raw",
      );
    }

    expect(setPhotoThumbStatuses).toHaveBeenCalledTimes(3);
    expect(setPhotoThumbStatuses).toHaveBeenNthCalledWith(1, [
      { photoId: "photo-0", status: "ready", error: null },
      { photoId: "photo-1", status: "ready", error: null },
    ]);
    expect(setPhotoThumbStatuses).toHaveBeenNthCalledWith(2, [
      { photoId: "photo-2", status: "ready", error: null },
      { photoId: "photo-3", status: "ready", error: null },
    ]);
    expect(setPhotoThumbStatuses).toHaveBeenNthCalledWith(3, [
      { photoId: "photo-4", status: "ready", error: null },
    ]);
  });

  it("bounds concurrent cache.get calls to the configured concurrency", async () => {
    const items = Array.from({ length: 8 }, (_, index) => makeCandidate(index));
    const { repo } = makeFakeRepo(items);
    let active = 0;
    let maxActive = 0;

    const { cache } = makeCache(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return {
        body: Buffer.from("jpg"),
        etag: '"clean-3-0123456789abcdef"',
        contentType: "image/jpeg" as const,
        file: "/tmp/thumb.jpg",
        fromCache: false,
      };
    });

    await warmAlbumThumbnails("album-1", { repository: repo, cache }, {
      batchSize: 8,
      concurrency: 3,
    });

    expect(maxActive).toBe(3);
  });

  it("isolates individual photo failures without failing remaining photos or the album", async () => {
    const items = [makeCandidate(0), makeCandidate(1), makeCandidate(2)];
    const { repo, setPhotoThumbStatuses } = makeFakeRepo(items);
    const { cache } = makeCache(async (photo) => {
      if (photo.id === "driveFile00001") {
        throw new Error("Drive has   no\nthumbnail   for driveFile00001");
      }
      return {
        body: Buffer.from("jpg"),
        etag: '"clean-3-0123456789abcdef"',
        contentType: "image/jpeg" as const,
        file: "/tmp/thumb.jpg",
        fromCache: false,
      };
    });

    const result = await warmAlbumThumbnails("album-1", { repository: repo, cache });

    expect(result).toEqual({ warmed: 2, failed: 1, skipped: 0 });
    expect(setPhotoThumbStatuses).toHaveBeenCalledTimes(1);
    expect(setPhotoThumbStatuses).toHaveBeenCalledWith([
      { photoId: "photo-0", status: "ready", error: null },
      {
        photoId: "photo-1",
        status: "failed",
        error: "Drive has no thumbnail for driveFile00001",
      },
      { photoId: "photo-2", status: "ready", error: null },
    ]);
  });

  it("is idempotent for ready photos and skips Drive calls for seed media", async () => {
    const items: WarmPhotoCandidate[] = [
      makeCandidate(0, { driveFileId: "seed-photo-01", thumbStatus: "ready" }),
      makeCandidate(1, { driveFileId: "seed-photo-02", thumbStatus: "pending" }),
      makeCandidate(2, { driveFileId: "driveFile00002", thumbStatus: "ready" }),
      makeCandidate(3, { driveFileId: "driveFile00003", thumbStatus: "pending" }),
    ];
    const { repo, setPhotoThumbStatuses } = makeFakeRepo(items);
    const { cache, get } = makeCache();

    const result = await warmAlbumThumbnails("album-1", { repository: repo, cache });

    expect(result).toEqual({ warmed: 2, failed: 0, skipped: 2 });
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith({ id: "driveFile00002", thumbnailLink: null }, 400, "clean");
    expect(get).toHaveBeenCalledWith({ id: "driveFile00003", thumbnailLink: null }, 400, "clean");
    expect(setPhotoThumbStatuses).toHaveBeenCalledWith([
      { photoId: "photo-1", status: "ready", error: null },
      { photoId: "photo-3", status: "ready", error: null },
    ]);
  });

  it("returns cleanly without initializing cache when album is missing or has only seed photos", async () => {
    const cacheFactory = vi.fn(() => makeCache().cache);

    const missing = makeFakeRepo([], false);
    await expect(
      warmAlbumThumbnails("missing-album", { repository: missing.repo, cache: cacheFactory }),
    ).resolves.toEqual({ warmed: 0, failed: 0, skipped: 0 });
    expect(cacheFactory).not.toHaveBeenCalled();

    const seedOnly = makeFakeRepo([
      makeCandidate(0, { driveFileId: "seed-photo-01", thumbStatus: "ready" as ThumbStatus }),
    ]);
    await expect(
      warmAlbumThumbnails("album-1", { repository: seedOnly.repo, cache: cacheFactory }),
    ).resolves.toEqual({ warmed: 0, failed: 0, skipped: 1 });
    expect(cacheFactory).not.toHaveBeenCalled();
  });

  it("propagates cache factory initialization errors instead of marking photos failed", async () => {
    const { repo, setPhotoThumbStatuses } = makeFakeRepo([makeCandidate(0)]);

    await expect(
      warmAlbumThumbnails("album-1", {
        repository: repo,
        cache: () => {
          throw new Error("GOOGLE_DRIVE_KEY_FILE missing");
        },
      }),
    ).rejects.toThrow("GOOGLE_DRIVE_KEY_FILE missing");

    expect(setPhotoThumbStatuses).not.toHaveBeenCalled();
  });
});
