import { getAuditService } from "@/server/audit/runtime";
import { parseAuditExportParams } from "@/server/audit/validation";
import { jsonError, requireApiAdmin } from "@/server/auth/api";

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseAuditExportParams(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return jsonError(400, parsed.error);
  }

  try {
    const csv = await getAuditService().exportCsv(parsed.data);
    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="potokuadrat-audit-log.csv"',
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    console.error("[audit] exporting audit CSV failed:", error);
    return jsonError(500, "Could not export audit log.");
  }
}
