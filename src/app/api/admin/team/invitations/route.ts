import type { IssuedUserInvite } from "@/contracts/team";
import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { inviteUserSchema } from "@/server/team/validation";

export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body.");
  }

  const parsed = inviteUserSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid invitation input.");
  }

  try {
    const issued: IssuedUserInvite = await getTeamService().inviteUser(
      {
        userId: auth.session.user.id,
        name: auth.session.user.name,
        email: auth.session.user.email,
      },
      parsed.data,
    );
    return Response.json(issued, { status: 201 });
  } catch (error) {
    return teamErrorResponse(error, "Could not create the invitation.");
  }
}
