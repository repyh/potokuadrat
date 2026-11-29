import type { AlbumStatus } from "@/contracts/album";
import type { ShareMode } from "@/contracts/share";

export type ShareAccess =
  | "ok"
  | "password_required"
  | "magic_link_required"
  | "expired"
  | "unavailable";

/** True when a share is revoked or belongs to an album whose indexing failed. */
export function isShareUnavailable(share: {
  revokedAt?: Date | null;
  albumStatus?: AlbumStatus;
}): boolean {
  return Boolean(share.revokedAt) || share.albumStatus === "failed";
}

/**
 * Resolves share access. Unavailability (revocation or failed album) always wins, then
 * expiry. A password or magic-link share is only `ok` when the caller presents valid
 * proof (a signed cookie and, for magic links, a live client session).
 */
export function resolveShareAccess(
  share: {
    mode: ShareMode;
    expiresAt: Date | null;
    revokedAt?: Date | null;
    albumStatus?: AlbumStatus;
  },
  now: Date = new Date(),
  authorized = false,
): ShareAccess {
  if (isShareUnavailable(share)) {
    return "unavailable";
  }

  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }

  if (share.mode === "public" || authorized) {
    return "ok";
  }

  return share.mode === "password" ? "password_required" : "magic_link_required";
}

/** One message per access state so every route answers the same way. */
export function accessErrorMessage(access: Exclude<ShareAccess, "ok">): string {
  switch (access) {
    case "expired":
      return "Share expired.";
    case "password_required":
      return "Share requires a password.";
    case "magic_link_required":
      return "Share requires a magic link.";
    default:
      return "Share unavailable.";
  }
}

export function statusForAccess(access: Exclude<ShareAccess, "ok">): number {
  switch (access) {
    case "expired":
      return 410;
    case "password_required":
    case "magic_link_required":
      return 403;
    default:
      return 404;
  }
}
