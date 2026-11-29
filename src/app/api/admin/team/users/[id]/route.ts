import type { TeamMember } from "@/contracts/team";
import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { disableUserBodySchema, userIdSchema } from "@/server/team/validation";

type Context = { params: Promise<{ id: string }> };

async function handleDisable(id: string): Promise<Response> {
  const parsedId = userIdSchema.safeParse(id);
  if (!parsedId.success) {
    return jsonError(404, "User not found.");
  }

  try {
    const member: TeamMember = await getTeamService().disableUser(parsedId.data);
    return Response.json({ member });
  } catch (error) {
    return teamErrorResponse(error, "Could not disable the user.");
  }
}

export async function DELETE(_request: Request, { params }: Context): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  return handleDisable(id);
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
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

  const parsed = disableUserBodySchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(400, "Only disabling an account is supported.");
  }

  const { id } = await params;
  return handleDisable(id);
}
