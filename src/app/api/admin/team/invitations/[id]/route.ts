import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { invitationIdSchema } from "@/server/team/validation";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, { params }: Context): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  const parsedId = invitationIdSchema.safeParse(id);
  if (!parsedId.success) {
    return jsonError(404, "Invitation not found.");
  }

  try {
    const deleted = await getTeamService().cancelInvitation(parsedId.data, {
      userId: auth.session.user.id,
      email: auth.session.user.email,
    });
    if (!deleted) {
      return jsonError(404, "Invitation not found.");
    }
    return Response.json({ ok: true, invitationId: parsedId.data });
  } catch (error) {
    return teamErrorResponse(error, "Could not cancel the invitation.");
  }
}
