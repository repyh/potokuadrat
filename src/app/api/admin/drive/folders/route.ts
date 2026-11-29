import type { DriveFoldersResponse } from "@/contracts/admin";
import { jsonError, requireApiAdmin } from "@/server/auth/api";
import { listDriveFolderOptions } from "@/server/drive/folders";

export async function GET(): Promise<Response> {
  const auth = await requireApiAdmin();
  if (!auth.ok) {
    return auth.response;
  }

  const listing = await listDriveFolderOptions();
  if (listing.error) {
    return jsonError(502, listing.error);
  }

  const body: DriveFoldersResponse = { folders: listing.folders };
  return Response.json(body);
}
