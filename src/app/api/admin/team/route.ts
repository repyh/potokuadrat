import type { TeamOverviewResponse } from "@/contracts/team";
import { requireApiAdmin } from "@/server/auth/api";
import { teamErrorResponse } from "@/server/team/http";
import { getTeamService } from "@/server/team/runtime";

export async function GET(): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body: TeamOverviewResponse = await getTeamService().overview();
    return Response.json(body);
  } catch (error) {
    return teamErrorResponse(error, "Could not load team members.");
  }
}
