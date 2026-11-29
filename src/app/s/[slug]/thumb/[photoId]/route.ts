import { isThumbWidth } from "@/server/drive/client";
import { getDriveRuntime } from "@/server/drive";
import { baseName, makeContentDisposition } from "@/server/drive/download";
import { isSeedMedia, seedMedia } from "@/server/drive/seed-media";
import type { ThumbMode } from "@/server/drive/thumb-cache";
import { formatThumbError, recordPhotoThumbStatus } from "@/server/photos/thumb-status";
import { authorizeShareRequest } from "@/server/shares/access-context";
import { resolveShareMedia } from "@/server/shares/media";
import { resolveStripMetadata, type ShareMode } from "@/server/shares/policy";
import { getShareRepository } from "@/server/shares/runtime";

const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PRIVATE_CACHE_CONTROL = "private, max-age=31536000, immutable";

type Context = { params: Promise<{ slug: string; photoId: string }> };

function cacheControlForShare(mode: ShareMode): string {
  return mode === "public" ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL;
}

function respondWithThumbnail(
  request: Request,
  url: URL,
  options: {
    body: Buffer;
    contentType: string;
    etag: string;
    cacheControl: string;
    downloadFilename: string;
  },
): Response {
  const headers = new Headers({
    "content-type": options.contentType,
    "cache-control": options.cacheControl,
    etag: options.etag,
    "x-content-type-options": "nosniff",
  });

  if (url.searchParams.get("download") === "1") {
    headers.set("content-disposition", makeContentDisposition(options.downloadFilename));
  }

  if (request.headers.get("if-none-match") === options.etag) {
    return new Response(null, { status: 304, headers });
  }

  headers.set("content-length", String(options.body.length));
  return new Response(request.method === "HEAD" ? null : new Uint8Array(options.body), {
    status: 200,
    headers,
  });
}

async function handle(request: Request, { params }: Context): Promise<Response> {
  const { slug, photoId } = await params;
  const url = new URL(request.url);
  const width = Number(url.searchParams.get("w") ?? 400);

  if (!isThumbWidth(width)) {
    return Response.json({ error: "Unsupported thumbnail width." }, { status: 400 });
  }

  const repository = getShareRepository();
  const resolved = await resolveShareMedia(repository, slug, photoId, {
    authorize: async (share) =>
      (await authorizeShareRequest(repository, request, share)).authorized,
  });
  if (!resolved.ok) {
    return Response.json({ error: resolved.error }, { status: resolved.status });
  }

  const { share, photo } = resolved;
  const mode: ThumbMode = resolveStripMetadata(share, share.organizationStripMetadata)
    ? "clean"
    : "raw";
  const cacheControl = cacheControlForShare(share.mode);
  const downloadFilename = `${baseName(photo.name)}-${width}.jpg`;

  // Development seed: no Drive credentials needed.
  if (isSeedMedia(photo.driveFileId)) {
    try {
      const seed = await seedMedia(photo.driveFileId, width, mode);
      if (seed) {
        return respondWithThumbnail(request, url, {
          body: seed.body,
          contentType: seed.contentType,
          etag: seed.etag,
          cacheControl,
          downloadFilename,
        });
      }
    } catch (error) {
      console.error("[share] seed media unavailable:", error);
      return Response.json({ error: "Seed media unavailable." }, { status: 502 });
    }
  }

  let cached;
  try {
    cached = await getDriveRuntime().cache.get(
      { id: photo.driveFileId, thumbnailLink: null },
      width,
      mode,
    );
  } catch (error) {
    console.error("[share] thumbnail unavailable:", error);
    await recordPhotoThumbStatus(
      repository,
      photo.id,
      "failed",
      formatThumbError(error),
      "[share]",
    );
    return Response.json({ error: "Thumbnail unavailable." }, { status: 502 });
  }

  if (photo.thumbStatus !== "ready") {
    await recordPhotoThumbStatus(repository, photo.id, "ready", null, "[share]");
  }

  return respondWithThumbnail(request, url, {
    body: cached.body,
    contentType: "image/jpeg",
    etag: cached.etag,
    cacheControl,
    downloadFilename,
  });
}

export async function GET(request: Request, context: Context): Promise<Response> {
  return handle(request, context);
}

export async function HEAD(request: Request, context: Context): Promise<Response> {
  return handle(request, context);
}
