import { beforeEach, describe, expect, it, vi } from "vitest";

const requireApiUserMock = vi.fn();
const getAlbumRepositoryMock = vi.fn();
const getDriveRuntimeMock = vi.fn();
const isSeedMediaMock = vi.fn();
const seedMediaMock = vi.fn();

vi.mock("@/server/auth/api", () => ({
  requireApiUser: (...args: unknown[]) => requireApiUserMock(...args),
}));

vi.mock("@/server/albums/runtime", () => ({
  getAlbumRepository: (...args: unknown[]) => getAlbumRepositoryMock(...args),
}));

vi.mock("@/server/drive", () => ({
  getDriveRuntime: (...args: unknown[]) => getDriveRuntimeMock(...args),
}));

vi.mock("@/server/drive/seed-media", () => ({
  isSeedMedia: (...args: unknown[]) => isSeedMediaMock(...args),
  seedMedia: (...args: unknown[]) => seedMediaMock(...args),
}));

import { GET } from "./route";

const ALBUM_ID = "11111111-1111-4111-8111-111111111111";
const PHOTO_ID = "22222222-2222-4222-8222-222222222222";

function makeContext(id = ALBUM_ID, photoId = PHOTO_ID) {
  return { params: Promise.resolve({ id, photoId }) };
}

function authUser(id = "user-1", role: "admin" | "member" = "member") {
  return { ok: true as const, session: { user: { id, role } } };
}

describe("admin album photo thumb route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isSeedMediaMock.mockReturnValue(false);
  });

  it("returns 401 when no user session exists", async () => {
    requireApiUserMock.mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Unauthorized." }, { status: 401 }),
    });

    const response = await GET(
      new Request(`https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb`),
      makeContext(),
    );

    expect(response.status).toBe(401);
  });

  it("returns 400 when an unsupported thumbnail width is requested", async () => {
    requireApiUserMock.mockResolvedValue(authUser("user-1", "member"));

    const response = await GET(
      new Request(
        `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=999`,
      ),
      makeContext(),
    );

    expect(response.status).toBe(400);
  });

  it("returns 404 when a member does not own the album, but allows an admin", async () => {
    requireApiUserMock.mockResolvedValueOnce(authUser("user-1", "member"));
    getAlbumRepositoryMock.mockReturnValue({
      getAlbum: vi.fn(async () => ({ id: ALBUM_ID, ownerUserId: "user-2" })),
      findAlbumPhotoMedia: vi.fn(async () => ({
        id: PHOTO_ID,
        driveFileId: "drive-file-1",
        name: "portrait.jpg",
        thumbStatus: "ready",
      })),
    });

    const memberResponse = await GET(
      new Request(`https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb`),
      makeContext(),
    );
    expect(memberResponse.status).toBe(404);

    requireApiUserMock.mockResolvedValueOnce(authUser("user-1", "admin"));
    getDriveRuntimeMock.mockReturnValue({
      cache: {
        get: vi.fn(async () => ({ etag: '"etag-admin"', body: Buffer.from([1, 2, 3]) })),
      },
    });
    const adminResponse = await GET(
      new Request(`https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb`),
      makeContext(),
    );
    expect(adminResponse.status).toBe(200);
  });

  it("serves thumbnail bytes with private cache-control for the owning member and honors 304", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const setPhotoThumbStatus = vi.fn(async () => {});
    requireApiUserMock.mockResolvedValue(authUser("user-1", "member"));
    getAlbumRepositoryMock.mockReturnValue({
      getAlbum: vi.fn(async () => ({ id: ALBUM_ID, ownerUserId: "user-1" })),
      findAlbumPhotoMedia: vi.fn(async () => ({
        id: PHOTO_ID,
        driveFileId: "drive-file-1",
        name: "portrait.jpg",
        thumbStatus: "pending",
      })),
      setPhotoThumbStatus,
    });
    getDriveRuntimeMock.mockReturnValue({
      cache: {
        get: vi.fn(async () => ({ etag: '"etag-1"', body: Buffer.from(bytes) })),
      },
    });

    const response = await GET(
      new Request(
        `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=400`,
      ),
      makeContext(),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(response.headers.get("etag")).toBe('"etag-1"');
    expect(setPhotoThumbStatus).toHaveBeenCalledWith(PHOTO_ID, "ready", null);

    const cached = await GET(
      new Request(
        `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=400`,
        { headers: { "if-none-match": '"etag-1"' } },
      ),
      makeContext(),
    );

    expect(cached.status).toBe(304);
  });

  it("skips setPhotoThumbStatus when already ready and marks failed on Drive error without blocking 502", async () => {
    const setPhotoThumbStatus = vi.fn(async () => {});
    requireApiUserMock.mockResolvedValue(authUser("user-1", "member"));
    getAlbumRepositoryMock.mockReturnValue({
      getAlbum: vi.fn(async () => ({ id: ALBUM_ID, ownerUserId: "user-1" })),
      findAlbumPhotoMedia: vi.fn(async () => ({
        id: PHOTO_ID,
        driveFileId: "drive-file-1",
        name: "portrait.jpg",
        thumbStatus: "ready",
      })),
      setPhotoThumbStatus,
    });
    getDriveRuntimeMock.mockReturnValue({
      cache: {
        get: vi.fn(async () => ({ etag: '"etag-1"', body: Buffer.from([1, 2, 3]) })),
      },
    });

    const readyRes = await GET(
      new Request(
        `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=400`,
      ),
      makeContext(),
    );
    expect(readyRes.status).toBe(200);
    expect(setPhotoThumbStatus).not.toHaveBeenCalled();

    const failingUpdate = vi.fn(async () => {
      throw new Error("DB down");
    });
    getAlbumRepositoryMock.mockReturnValue({
      getAlbum: vi.fn(async () => ({ id: ALBUM_ID, ownerUserId: "user-1" })),
      findAlbumPhotoMedia: vi.fn(async () => ({
        id: PHOTO_ID,
        driveFileId: "drive-file-1",
        name: "portrait.jpg",
        thumbStatus: "pending",
      })),
      setPhotoThumbStatus,
    });
    getDriveRuntimeMock.mockReturnValue({
      cache: {
        get: vi.fn(async () => {
          throw new Error("Drive quota exceeded");
        }),
      },
    });

    const failedRes = await GET(
      new Request(
        `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=400`,
      ),
      makeContext(),
    );
    expect(failedRes.status).toBe(502);
    expect(setPhotoThumbStatus).toHaveBeenCalledWith(PHOTO_ID, "failed", "Drive quota exceeded");

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      getAlbumRepositoryMock.mockReturnValue({
        getAlbum: vi.fn(async () => ({ id: ALBUM_ID, ownerUserId: "user-1" })),
        findAlbumPhotoMedia: vi.fn(async () => ({
          id: PHOTO_ID,
          driveFileId: "drive-file-1",
          name: "portrait.jpg",
          thumbStatus: "pending",
        })),
        setPhotoThumbStatus: failingUpdate,
      });

      const resilientRes = await GET(
        new Request(
          `https://example.test/api/admin/albums/${ALBUM_ID}/photos/${PHOTO_ID}/thumb?w=400`,
        ),
        makeContext(),
      );
      expect(resilientRes.status).toBe(502);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
