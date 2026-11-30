import { useSyncExternalStore } from "react";

import type { Photo } from "@/contracts/album";
import type { DownloadQuality } from "@/contracts/share";

export type MasonryColumnCount = 2 | 3 | 4;

export const MOBILE_BREAKPOINT_PX = 640;
export const COMPACT_BREAKPOINT_PX = 920;

const MIN_ASPECT_RATIO = 0.35;
const MAX_ASPECT_RATIO = 3;

export interface MasonryEntry<T> {
  item: T;
  index: number;
}

/**
 * Maps viewport width to the wireframe masonry column counts:
 * 4 columns on desktop (>920px), 3 on compact/tablet (<=920px), 2 on mobile (<=640px).
 */
export function resolveMasonryColumnCount(viewportWidth: number): MasonryColumnCount {
  if (viewportWidth <= MOBILE_BREAKPOINT_PX) {
    return 2;
  }
  if (viewportWidth <= COMPACT_BREAKPOINT_PX) {
    return 3;
  }
  return 4;
}

/**
 * Returns the natural aspect ratio (width / height) of a photo for masonry height balancing.
 * Falls back to 2/3 for portrait and 4/3 for landscape/unknown when dimensions are missing.
 */
export function resolvePhotoAspectRatio(
  photo: Pick<Photo, "width" | "height" | "orientation">,
): number {
  if (
    typeof photo.width === "number" &&
    typeof photo.height === "number" &&
    Number.isFinite(photo.width) &&
    Number.isFinite(photo.height) &&
    photo.width > 0 &&
    photo.height > 0
  ) {
    const ratio = photo.width / photo.height;
    return Math.min(MAX_ASPECT_RATIO, Math.max(MIN_ASPECT_RATIO, ratio));
  }

  return photo.orientation === "portrait" ? 2 / 3 : 4 / 3;
}

/**
 * Formats a CSS `aspect-ratio` declaration preserving the photo's natural dimensions.
 */
export function formatPhotoAspectRatio(
  photo: Pick<Photo, "width" | "height" | "orientation">,
): string {
  if (
    typeof photo.width === "number" &&
    typeof photo.height === "number" &&
    Number.isFinite(photo.width) &&
    Number.isFinite(photo.height) &&
    photo.width > 0 &&
    photo.height > 0
  ) {
    return `${photo.width} / ${photo.height}`;
  }

  return photo.orientation === "portrait" ? "2 / 3" : "4 / 3";
}

/**
 * Packs items into `columnCount` vertical columns by placing each item into the currently
 * shortest column (using normalized height `1 / aspectRatio`). Preserves top-row left-to-right
 * reading order and avoids row-height whitespace gaps between portrait and landscape frames.
 */
export function distributeMasonryColumns<T>(
  items: readonly T[],
  columnCount: number,
  getAspectRatio: (item: T) => number,
): Array<Array<MasonryEntry<T>>> {
  const safeCount = Math.max(1, Math.floor(columnCount));
  const columns: Array<Array<MasonryEntry<T>>> = Array.from({ length: safeCount }, () => []);
  const columnHeights = new Array<number>(safeCount).fill(0);

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) {
      continue;
    }

    let shortestCol = 0;
    for (let col = 1; col < safeCount; col += 1) {
      if (columnHeights[col]! < columnHeights[shortestCol]!) {
        shortestCol = col;
      }
    }

    columns[shortestCol]!.push({ item, index });

    const rawRatio = getAspectRatio(item);
    const safeRatio =
      Number.isFinite(rawRatio) && rawRatio > 0
        ? Math.min(MAX_ASPECT_RATIO, Math.max(MIN_ASPECT_RATIO, rawRatio))
        : 4 / 3;
    columnHeights[shortestCol] = columnHeights[shortestCol]! + 1 / safeRatio;
  }

  return columns;
}

/** Pure toggle helper for multi-photo batch selection sets. */
export function toggleSelectedId(
  selected: ReadonlySet<string>,
  photoId: string,
): Set<string> {
  const next = new Set(selected);
  if (next.has(photoId)) {
    next.delete(photoId);
  } else {
    next.add(photoId);
  }
  return next;
}

/** Adds every currently visible photo id to the selection set without mutating the input. */
export function selectAllVisibleIds(
  selected: ReadonlySet<string>,
  photos: readonly Pick<Photo, "id">[],
): Set<string> {
  const next = new Set(selected);
  for (const photo of photos) {
    next.add(photo.id);
  }
  return next;
}

/** Returns selected photo ids that are not yet marked as favorites. */
export function getUnfavoritedSelectedIds(
  selected: ReadonlySet<string>,
  favoriteIds: ReadonlySet<string>,
): string[] {
  const result: string[] = [];
  for (const id of selected) {
    if (!favoriteIds.has(id)) {
      result.push(id);
    }
  }
  return result;
}

/** Builds the archive download URL for an explicit selection of photo ids. */
export function buildSelectedArchiveUrl(
  slug: string,
  quality: DownloadQuality,
  photoIds: readonly string[],
): string {
  const params = new URLSearchParams({
    quality,
    scope: "all",
  });
  if (photoIds.length > 0) {
    params.set("ids", photoIds.join(","));
  }
  return `/api/share/${encodeURIComponent(slug)}/download.zip?${params.toString()}`;
}

const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT_PX}px)`;
const COMPACT_QUERY = `(max-width: ${COMPACT_BREAKPOINT_PX}px)`;

function subscribeMasonryBreakpoints(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }

  const mobileMql = window.matchMedia(MOBILE_QUERY);
  const compactMql = window.matchMedia(COMPACT_QUERY);

  mobileMql.addEventListener("change", callback);
  compactMql.addEventListener("change", callback);
  return () => {
    mobileMql.removeEventListener("change", callback);
    compactMql.removeEventListener("change", callback);
  };
}

function getMasonryColumnSnapshot(): MasonryColumnCount {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return 4;
  }
  if (window.matchMedia(MOBILE_QUERY).matches) {
    return 2;
  }
  if (window.matchMedia(COMPACT_QUERY).matches) {
    return 3;
  }
  return 4;
}

function getMasonryColumnServerSnapshot(): MasonryColumnCount {
  return 4;
}

/**
 * Reactively tracks the active wireframe masonry column count (4 / 3 / 2) using matchMedia.
 */
export function useMasonryColumnCount(): MasonryColumnCount {
  return useSyncExternalStore(
    subscribeMasonryBreakpoints,
    getMasonryColumnSnapshot,
    getMasonryColumnServerSnapshot,
  );
}
