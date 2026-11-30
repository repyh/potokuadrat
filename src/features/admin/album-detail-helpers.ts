import type { AlbumDetail } from "@/contracts/admin";
import type { AlbumIndexProgress, AlbumStatus } from "@/contracts/album";

import { formatCount } from "./format";

export type ReindexMode = "incremental" | "full";

export interface AlbumRecoveryState {
  showIndexingFailed: boolean;
  showDriveAccessLost: boolean;
}

export function isIndexingTerminalStatus(status: AlbumStatus): boolean {
  return status !== "indexing";
}

export function indexingStatusHeadline(status: AlbumStatus): string {
  if (status === "indexing") {
    return "Indexing in progress";
  }
  if (status === "failed") {
    return "Indexing failed";
  }
  return "Indexing complete";
}

/**
 * Formats the O5 progress strip breakdown (`ready · failed · missing`, plus `pending` when active).
 */
export function formatIndexProgressSummary(progress: AlbumIndexProgress): string {
  const parts = [
    `${formatCount(progress.ready)} ready`,
    ...(progress.pending > 0 ? [`${formatCount(progress.pending)} pending`] : []),
    `${formatCount(progress.failed)} failed`,
    `${formatCount(progress.missing)} missing`,
  ];
  return parts.join(" · ");
}

/**
 * Computes the O11 organizer recovery banners for an album detail page.
 * - `showIndexingFailed`: `album.status === "failed"`
 * - `showDriveAccessLost`: Drive discovery/update error detected, no linked folders remain,
 *   or every indexed photo was tombstoned as missing from Drive.
 */
export function deriveAlbumRecoveryState(
  detail: AlbumDetail,
  driveAccessErrorDetected = false,
): AlbumRecoveryState {
  const showIndexingFailed = detail.album.status === "failed";
  const allPhotosMissing =
    detail.progress.total > 0 &&
    detail.progress.missing >= detail.progress.total &&
    detail.progress.ready === 0 &&
    detail.progress.pending === 0;
  const noFoldersLinked = detail.folders.length === 0;

  return {
    showIndexingFailed,
    showDriveAccessLost: driveAccessErrorDetected || noFoldersLinked || allPhotosMissing,
  };
}
