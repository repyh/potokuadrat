import { jsonError, requireApiUser } from "@/server/auth/api";
import { getAlbumService } from "@/server/albums/runtime";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  const album = await getAlbumService().detail(
    { userId: auth.session.user.id, role: auth.session.user.role },
    id,
  );

  if (!album) {
    return jsonError(404, "Album not found.");
  }

  return Response.json({ album });
}
