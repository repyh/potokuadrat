import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ShareMode } from "@/contracts/share";
import { createThumbnailCache } from "@/server/drive/thumb-cache";
import type { SharePhotoRecord, ShareRecord } from "@/server/shares/repository";
import { buildJpeg, segment } from "@/test/jpeg";

const getShareRepositoryMock = vi.fn();
const authorizeShareRequestMock = vi.fn();
const getDriveRuntimeMock = vi.fn();

vi.mock("@/server/shares/runtime", () => ({
  getShareRepository: (...args: unknown[]) => getShareRepositoryMock(...args),
}));

vi.mock("@/server/shares/access-context", () => ({
  authorizeShareRequest: (...args: unknown[]) => authorizeShareRequestMock(...args),
}));

vi.mock("@/server/drive", () => ({
  getDriveRuntime: (...args: unknown[]) => getDriveRuntimeMock(...args),
}));

import { GET, HEAD } from "./route";

const SLUG = "wedding-2026";
const PHOTO_ID = "22222222-2222-4222-8222-222222222222";
const JPEG_WITH_EXIF = buildJpeg([segment(0xe1, "Exif\0\0GPS 1.234,5.678")]);
const JPEG_NO_EXIF = buildJpeg([segment(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0")]);

let thumbDir: string;
let seedDir: string;

function makeContext(slug = SLUG, photoId = PHOTO_ID) {
  return { params: Promise.resolve({ slug, photoId }) };
}

function makeShare(overrides: Partial<ShareRecord> = {}): ShareRecord {
  return {
    id: "share-1",
    albumId: "album-1",
    albumSlug: "album-1",
    albumTitle: "Album 1",
    albumStatus: "ready",
    albumBranding: null,
    photographerName: "Studio",
    photoCount: 1,
    totalBytes: JPEG_NO_EXIF.length,
    landscapeCount: 1,
    portraitCount: 0,
    slug: SLUG,
    mode: "public",
    passwordHash: null,
    expiresAt: null,
    revokedAt: null,
    allowDownload: true,
    allowedQualities: ["original", "web"],
    stripMetadata: null,
    shareBranding: null,
    organizationName: "Org",
    organizationTitle: null,
    organizationLogo: null,
    organizationAccent: null,
    organizationFooterEnabled: true,
    organizationStripMetadata: true,
    ...overrides,
  };
}

function makePhoto(
  driveFileId = "driveFile0001",
  thumbStatus: SharePhotoRecord["thumbStatus"] = "pending",
): SharePhotoRecord {
  return {
    id: PHOTO_ID,
    driveFileId,
    name: "Ceremony 01.jpg",
    width: 4000,
    height: 3000,
    mimeType: "image/jpeg",
    bytes: 123456,
    thumbStatus,
  };
}

function setupRepo(
  share: ShareRecord,
  photo: SharePhotoRecord,
  setPhotoThumbStatus = vi.fn(async () => {}),
) {
  getShareRepositoryMock.mockReturnValue({
    findBySlug: vi.fn(async () => share),
    getSharePhoto: vi.fn(async () => photo),
    setPhotoThumbStatus,
  });
  return { setPhotoThumbStatus };
}

describe("share thumbnail route", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    thumbDir = await mkdtemp(join(tmpdir(), "potokuadrat-route-thumb-"));
    seedDir = await mkdtemp(join(tmpdir(), "potokuadrat-route-seed-"));
    vi.stubEnv("SEED_MEDIA_DIR", seedDir);
    authorizeShareRequestMock.mockResolvedValue({ authorized: true, sessionId: "sess-1" });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(thumbDir, { recursive: true, force: true });
    await rm(seedDir, { recursive: true, force: true });
  });

  describe.each<{ mode: ShareMode; expectedCacheControl: string }>([
    { mode: "public", expectedCacheControl: "public, max-age=31536000, immutable" },
    { mode: "password", expectedCacheControl: "private, max-age=31536000, immutable" },
    { mode: "magic_link", expectedCacheControl: "private, max-age=31536000, immutable" },
  ])("cache-control for $mode share", ({ mode, expectedCacheControl }) => {
    it("applies the expected Cache-Control on Drive 200, HEAD, and 304 responses", async () => {
      const cache = createThumbnailCache({
        dir: thumbDir,
        drive: {
          fetchThumbnail: vi.fn(async () => ({
            body: JPEG_WITH_EXIF,
            contentType: "image/jpeg",
          })),
        },
      });
      getDriveRuntimeMock.mockReturnValue({ cache });
      setupRepo(makeShare({ mode }), makePhoto("driveFile0001"));

      const getResponse = await GET(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400&download=1`),
        makeContext(),
      );

      expect(getResponse.status).toBe(200);
      expect(getResponse.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(getResponse.headers.get("x-content-type-options")).toBe("nosniff");
      expect(getResponse.headers.get("content-disposition")).toBe(
        'attachment; filename="Ceremony 01-400.jpg"',
      );
      const etag = getResponse.headers.get("etag");
      expect(etag).toBeTruthy();

      const headResponse = await HEAD(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`, { method: "HEAD" }),
        makeContext(),
      );
      expect(headResponse.status).toBe(200);
      expect(headResponse.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(headResponse.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Number(headResponse.headers.get("content-length"))).toBeGreaterThan(0);
      expect(await headResponse.text()).toBe("");

      const notModified = await GET(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`, {
          headers: { "if-none-match": etag! },
        }),
        makeContext(),
      );
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(notModified.headers.get("etag")).toBe(etag);
      expect(notModified.headers.get("x-content-type-options")).toBe("nosniff");
    });

    it("applies the expected Cache-Control on seed media 200, HEAD, and 304 responses", async () => {
      await writeFile(join(seedDir, "seed-photo-01-400.jpg"), JPEG_WITH_EXIF);
      setupRepo(makeShare({ mode }), makePhoto("seed-photo-01"));

      const getResponse = await GET(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`),
        makeContext(),
      );

      expect(getResponse.status).toBe(200);
      expect(getResponse.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(getResponse.headers.get("x-content-type-options")).toBe("nosniff");
      const etag = getResponse.headers.get("etag");
      expect(etag).toBeTruthy();

      const headResponse = await HEAD(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`, { method: "HEAD" }),
        makeContext(),
      );
      expect(headResponse.status).toBe(200);
      expect(headResponse.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(await headResponse.text()).toBe("");

      const notModified = await GET(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`, {
          headers: { "if-none-match": etag! },
        }),
        makeContext(),
      );
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get("cache-control")).toBe(expectedCacheControl);
      expect(notModified.headers.get("etag")).toBe(etag);
    });
  });

  it("isolates clean vs raw ETags even for EXIF-free JPEGs and enforces server policy over query params", async () => {
    const cache = createThumbnailCache({
      dir: thumbDir,
      drive: {
        fetchThumbnail: vi.fn(async () => ({
          body: JPEG_NO_EXIF,
          contentType: "image/jpeg",
        })),
      },
    });
    getDriveRuntimeMock.mockReturnValue({ cache });

    setupRepo(makeShare({ stripMetadata: false, organizationStripMetadata: true }), makePhoto());
    const rawRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400&m=raw`),
      makeContext(),
    );
    const rawEtag = rawRes.headers.get("etag")!;
    expect(rawRes.status).toBe(200);

    // Switching share policy to clean must not match the raw ETag, even if ?m=raw is forged.
    setupRepo(makeShare({ stripMetadata: true, organizationStripMetadata: false }), makePhoto());
    const cleanRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400&m=raw`, {
        headers: { "if-none-match": rawEtag },
      }),
      makeContext(),
    );
    expect(cleanRes.status).toBe(200);
    expect(cleanRes.headers.get("etag")).not.toBe(rawEtag);
    expect(cleanRes.headers.get("etag")).toMatch(/^"clean-/);
  });

  it("isolates clean vs raw ETags on seed media", async () => {
    await writeFile(join(seedDir, "seed-photo-02-400.jpg"), JPEG_NO_EXIF);

    setupRepo(makeShare({ stripMetadata: false }), makePhoto("seed-photo-02"));
    const rawRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400&m=raw`),
      makeContext(),
    );
    const rawEtag = rawRes.headers.get("etag")!;

    setupRepo(makeShare({ stripMetadata: true }), makePhoto("seed-photo-02"));
    const cleanRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400&m=clean`, {
        headers: { "if-none-match": rawEtag },
      }),
      makeContext(),
    );

    expect(cleanRes.status).toBe(200);
    expect(cleanRes.headers.get("etag")).not.toBe(rawEtag);
    expect(cleanRes.headers.get("etag")).toMatch(/^"seed-clean-/);
  });

  it("transitions thumbStatus to ready and clears error on Drive fetch success, and skips when already ready", async () => {
    const cache = createThumbnailCache({
      dir: thumbDir,
      drive: {
        fetchThumbnail: vi.fn(async () => ({
          body: JPEG_NO_EXIF,
          contentType: "image/jpeg",
        })),
      },
    });
    getDriveRuntimeMock.mockReturnValue({ cache });

    const { setPhotoThumbStatus: markReady } = setupRepo(
      makeShare(),
      makePhoto("driveFile0001", "pending"),
    );
    const pendingRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`),
      makeContext(),
    );
    expect(pendingRes.status).toBe(200);
    expect(markReady).toHaveBeenCalledWith(PHOTO_ID, "ready", null);

    const { setPhotoThumbStatus: skipReady } = setupRepo(
      makeShare(),
      makePhoto("driveFile0001", "ready"),
    );
    const readyRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`),
      makeContext(),
    );
    expect(readyRes.status).toBe(200);
    expect(skipReady).not.toHaveBeenCalled();
  });

  it("transitions thumbStatus to failed with error on Drive failure and still returns 502 if DB update fails", async () => {
    getDriveRuntimeMock.mockReturnValue({
      cache: {
        get: vi.fn(async () => {
          throw new Error("Drive 503 upstream timeout");
        }),
      },
    });

    const { setPhotoThumbStatus } = setupRepo(makeShare(), makePhoto("driveFile0001", "pending"));
    const failedRes = await GET(
      new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`),
      makeContext(),
    );
    expect(failedRes.status).toBe(502);
    expect(setPhotoThumbStatus).toHaveBeenCalledWith(
      PHOTO_ID,
      "failed",
      "Drive 503 upstream timeout",
    );

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      setupRepo(
        makeShare(),
        makePhoto("driveFile0001", "pending"),
        vi.fn(async () => {
          throw new Error("DB connection lost");
        }),
      );
      const dbErrorRes = await GET(
        new Request(`https://example.test/s/${SLUG}/thumb/${PHOTO_ID}?w=400`),
        makeContext(),
      );
      expect(dbErrorRes.status).toBe(502);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
