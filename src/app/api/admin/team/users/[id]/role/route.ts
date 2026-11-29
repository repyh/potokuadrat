import type { TeamMember } from "@/contracts/team";
import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { updateUserRoleSchema, userIdSchema } from "@/server/team/validation";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  const parsedId = userIdSchema.safeParse(id);
  if (!parsedId.success) {
    return jsonError(404, "User not found.");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body.");
  }

  const parsed = updateUserRoleSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid role.");
  }

  try {
    const member: TeamMember = await getTeamService().updateRole(
      {
        userId: parsedId.data,
        role: parsed.data.role,
      },
      {
        userId: auth.session.user.id,
        email: auth.session.user.email,
      },
    );
    return Response.json({ member });
  } catch (error) {
    return teamErrorResponse(error, "Could not update the user role.");
  }
}
