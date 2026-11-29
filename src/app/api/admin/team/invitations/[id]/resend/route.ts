import type { IssuedUserInvite } from "@/contracts/team";
import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { invitationIdSchema } from "@/server/team/validation";

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Context): Promise<Response> {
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
    const issued: IssuedUserInvite = await getTeamService().resendInvitation(
      {
        userId: auth.session.user.id,
        name: auth.session.user.name,
        email: auth.session.user.email,
      },
      parsedId.data,
    );
    return Response.json(issued);
  } catch (error) {
    return teamErrorResponse(error, "Could not resend the invitation.");
  }
}
