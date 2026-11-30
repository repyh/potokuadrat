"use client";

import type { CSSProperties } from "react";

import { distributeMasonryColumns, useMasonryColumnCount } from "./masonry";

/**
 * A tonal placeholder for the masonry photo grid. Each tile uses a representative
 * portrait, landscape, or square aspect ratio matching the uncropped masonry layout.
 */
const TILE_RATIOS = [
  { css: "4 / 3", ratio: 4 / 3 },
  { css: "2 / 3", ratio: 2 / 3 },
  { css: "3 / 2", ratio: 3 / 2 },
  { css: "2 / 3", ratio: 2 / 3 },
  { css: "3 / 2", ratio: 3 / 2 },
  { css: "4 / 3", ratio: 4 / 3 },
  { css: "2 / 3", ratio: 2 / 3 },
  { css: "1 / 1", ratio: 1 },
  { css: "4 / 3", ratio: 4 / 3 },
  { css: "3 / 2", ratio: 3 / 2 },
  { css: "1 / 1", ratio: 1 },
  { css: "2 / 3", ratio: 2 / 3 },
] as const;

export interface ShareGridSkeletonProps {
  count?: number;
  label?: string;
}

export function ShareGridSkeleton({
  count = TILE_RATIOS.length,
  label = "Loading photographs",
}: ShareGridSkeletonProps) {
  const columnCount = useMasonryColumnCount();
  const items = Array.from({ length: count }, (_, index) => TILE_RATIOS[index % TILE_RATIOS.length]!);
  const columns = distributeMasonryColumns(items, columnCount, (item) => item.ratio);

  return (
    <div
      className="share-grid share-masonry"
      style={{ "--masonry-cols": columnCount } as CSSProperties}
      aria-busy="true"
      aria-label={label}
    >
      {columns.map((col, colIndex) => (
        <div key={colIndex} className="share-masonry-col">
          {col.map(({ item, index }) => (
            <div
              key={index}
              className="share-tile share-tile-skeleton"
              style={{ aspectRatio: item.css }}
            >
              <span
                className="ui-skeleton-bar"
                style={{ width: "100%", height: "100%" }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
