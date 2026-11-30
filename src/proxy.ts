import { NextResponse, type NextRequest } from "next/server";

import { isShareUnavailable } from "@/server/shares/access";
import { getShareRepository } from "@/server/shares/runtime";

/**
 * Next.js Cache Components (PPR) streams dynamic `/s/[slug]` routes with an initial
 * HTTP 200 shell before `page.tsx` runs `notFound()`. Checking share existence and
 * availability here lets unknown, revoked, or failed-album shares rewrite to the
 * static `/share-unavailable` 404 route so browsers, crawlers, and monitors receive
 * a real HTTP 404 alongside the C6 unavailable UI.
 */
export async function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.next();
  }

  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  if (segments.length !== 2 || segments[0] !== "s") {
    return NextResponse.next();
  }

  const rewriteUnavailable = () => {
    const response = NextResponse.rewrite(new URL("/share-unavailable", request.url));
    response.headers.set("cache-control", "private, no-store");
    return response;
  };

  let slug = segments[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    return rewriteUnavailable();
  }

  try {
    const share = await getShareRepository().findBySlug(slug);
    if (!share || isShareUnavailable(share)) {
      return rewriteUnavailable();
    }
  } catch (error) {
    // Let the `[slug]` route's error boundary surface database failures cleanly.
    console.error("[share-proxy] share lookup failed:", error);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/s/:slug"],
};
