import type { AuditLogPage } from "@/contracts/audit";
import { getAuditService } from "@/server/audit/runtime";
import { parseAuditQueryParams } from "@/server/audit/validation";
import { jsonError, requireApiAdmin } from "@/server/auth/api";

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseAuditQueryParams(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return jsonError(400, parsed.error);
  }

  try {
    const page: AuditLogPage = await getAuditService().query(parsed.data);
    return Response.json(page, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("[audit] querying audit events failed:", error);
    return jsonError(500, "Could not load audit log.");
  }
}
