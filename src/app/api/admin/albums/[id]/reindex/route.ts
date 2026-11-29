import { jsonError, requireApiUser } from "@/server/auth/api";
import { getAlbumService } from "@/server/albums/runtime";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  const mode = new URL(request.url).searchParams.get("mode") ?? "full";
  if (mode !== "full" && mode !== "incremental") {
    return jsonError(400, "Unsupported re-index mode.");
  }

  const queued = await getAlbumService().reindex(
    { userId: auth.session.user.id, role: auth.session.user.role },
    id,
    mode,
  );

  if (!queued) {
    return jsonError(404, "Album not found.");
  }

  return Response.json({ ok: true, data: { albumId: id } }, { status: 202 });
}
