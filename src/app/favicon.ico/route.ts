import { readFile } from "node:fs/promises";
import path from "node:path";

import { connection } from "next/server";

import { isLocalBrandingLogoPath } from "@/contracts/branding";
import { getOrganizationRepository } from "@/server/organizations/runtime";

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  ico: "image/x-icon",
};

const DEFAULT_FAVICON_PATH = path.join(
  process.cwd(),
  "public",
  "branding",
  "default-favicon.ico",
);

interface FaviconSource {
  body: Uint8Array<ArrayBuffer>;
  contentType: string;
  etag: string;
}

function brandingDir(): string {
  return process.env.BRANDING_DIR?.trim() || path.join(process.cwd(), ".data", "branding");
}

async function readSource(filePath: string, etag: string): Promise<FaviconSource | null> {
  try {
    const body = await readFile(filePath);
    const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
    return {
      body: new Uint8Array(body),
      contentType: EXT_TO_MIME[ext] ?? "image/png",
      etag,
    };
  } catch {
    return null;
  }
}

async function readLogoSource(logo: string | null): Promise<FaviconSource | null> {
  if (!logo || !isLocalBrandingLogoPath(logo)) {
    return null;
  }

  const filename = logo.slice(logo.lastIndexOf("/") + 1);
  return readSource(
    path.join(/*turbopackIgnore: true*/ brandingDir(), filename),
    `"logo-${filename}"`,
  );
}

/**
 * The browser tab icon follows the uploaded organization logo. The response is
 * request-time and revalidated by ETag so a logo change applies without a rebuild,
 * and the shipped default icon is served when no logo is configured or readable.
 */
export async function GET(request: Request): Promise<Response> {
  // Request-time keeps the organization lookup out of the build-time prerender.
  await connection();

  let logo: string | null = null;
  try {
    const organization = await getOrganizationRepository().get();
    logo = organization?.logo ?? null;
  } catch (error) {
    console.error("[favicon] organization logo lookup failed:", error);
  }

  const source =
    (await readLogoSource(logo)) ??
    (await readSource(DEFAULT_FAVICON_PATH, '"default-favicon"'));
  if (!source) {
    return new Response(null, { status: 404 });
  }

  const ifNoneMatch = request.headers.get("if-none-match");
  const isFresh = ifNoneMatch
    ?.split(",")
    .map((value) => value.trim())
    .includes(source.etag);

  if (isFresh) {
    return new Response(null, {
      status: 304,
      headers: { etag: source.etag, "cache-control": "no-cache" },
    });
  }

  return new Response(source.body, {
    status: 200,
    headers: {
      "content-type": source.contentType,
      "cache-control": "no-cache",
      etag: source.etag,
      "x-content-type-options": "nosniff",
    },
  });
}
