/** Accepts a bare Drive folder id or a folder URL and returns the id. */
export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }

  const pathMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  try {
    const url = new URL(trimmed);
    const idParam = url.searchParams.get("id")?.trim();
    if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
      return idParam;
    }
  } catch {
    // Bare folder IDs are not URLs.
  }

  return trimmed;
}
