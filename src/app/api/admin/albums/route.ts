import { requireApiUser } from "@/server/auth/api";
import { getAlbumService } from "@/server/albums/runtime";
import { AlbumValidationError } from "@/server/albums/service";
import { createAlbumSchema } from "@/server/albums/validation";

export async function GET(): Promise<Response> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  const albums = await getAlbumService().list({
    userId: auth.session.user.id,
    role: auth.session.user.role,
  });
  return Response.json({ albums });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createAlbumSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid album input." },
      { status: 400 },
    );
  }

  try {
    const album = await getAlbumService().create(
      { userId: auth.session.user.id, role: auth.session.user.role },
      parsed.data,
    );
    return Response.json({ ok: true, data: album }, { status: 201 });
  } catch (error) {
    if (error instanceof AlbumValidationError) {
      return Response.json({ ok: false, error: error.message }, { status: 400 });
    }
    console.error("[admin] album creation failed:", error);
    return Response.json(
      { ok: false, error: "Could not create the album. Try again." },
      { status: 500 },
    );
  }
}
