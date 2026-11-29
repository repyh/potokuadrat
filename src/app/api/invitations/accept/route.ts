import { jsonError } from "@/server/auth/api";
import { getOrganizationRepository } from "@/server/organizations/runtime";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";
import { acceptInvitationSchema, inviteTokenSchema } from "@/server/team/validation";

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const parsedToken = inviteTokenSchema.safeParse(token);
  if (!parsedToken.success) {
    return Response.json(
      { valid: false, error: "Invitation not found.", code: "invalid" },
      { status: 404 },
    );
  }

  try {
    const [invitation, org] = await Promise.all([
      getTeamService().previewInvitation(parsedToken.data),
      getOrganizationRepository().get().catch(() => null),
    ]);
    return Response.json({
      valid: true,
      invitation: {
        ...invitation,
        organizationName: org?.title?.trim() || org?.name?.trim() || "Potokuadrat",
      },
    });
  } catch (error) {
    return teamErrorResponse(error, "Could not verify the invitation.");
  }
}

export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, "Invalid JSON body.");
  }

  const parsed = acceptInvitationSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid invitation input.");
  }

  try {
    const user = await getTeamService().acceptInvitation(parsed.data);
    return Response.json({ ok: true, user }, { status: 201 });
  } catch (error) {
    return teamErrorResponse(error, "Could not accept the invitation.");
  }
}
