import type { RecordPhotoViewResponse } from "@/contracts/share";

import { getAnalyticsService } from "@/server/analytics/runtime";
import { authorizeShareRequest } from "@/server/shares/access-context";
import { resolveShareMedia } from "@/server/shares/media";
import { getShareRepository } from "@/server/shares/runtime";

type Context = { params: Promise<{ slug: string; photoId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { slug, photoId } = await params;
  const repository = getShareRepository();
  const resolved = await resolveShareMedia(repository, slug, photoId, {
    authorize: async (share) =>
      (await authorizeShareRequest(repository, request, share)).authorized,
  });

  if (!resolved.ok) {
    return Response.json(
      { error: resolved.error },
      { status: resolved.status, headers: { "cache-control": "no-store" } },
    );
  }

  const recorded = await getAnalyticsService().recordPhotoView(
    resolved.share.id,
    resolved.photo.id,
    request.headers,
  );

  const body: RecordPhotoViewResponse = { recorded };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
