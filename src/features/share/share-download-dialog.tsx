"use client";

import { useState } from "react";

import type { DownloadQuality, DownloadScope, ShareMode } from "@/contracts/share";
import { Alert, Button, Dialog } from "@/components/ui";

import { formatShareBytes } from "./format-bytes";
import "./client-gate-dialog.css";

/** Mirrors `MAX_ARCHIVE_PHOTOS` and `MAX_ARCHIVE_BYTES` (HTTP 413 cap, Spec §12). */
export const MAX_ZIP_PHOTOS = 500;
export const MAX_ZIP_BYTES = 2 * 1024 ** 3;
export const LARGE_ARCHIVE_PHOTOS = 100;
export const LARGE_ARCHIVE_BYTES = 250 * 1024 ** 2;
export const WEB_2048_SIZE_RATIO = 0.2;

export interface SelectionSizeEstimate {
  originalBytes: number;
  webBytes: number;
  isOriginalApproximate: boolean;
}

export interface ArchiveLimitStatus {
  exceedsPhotoLimit: boolean;
  exceedsByteLimit: boolean;
  blocked: boolean;
  isLarge: boolean;
}

export function estimateWebBytes(originalBytes: number): number {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0) {
    return 0;
  }
  return Math.max(1, Math.min(originalBytes, Math.round(originalBytes * WEB_2048_SIZE_RATIO)));
}

export type ShareDownloadDialogScope = DownloadScope | "selected";

export function estimateSelectionBytes(input: {
  scope: ShareDownloadDialogScope;
  totalCount: number;
  totalBytes: number;
  favoriteIds: string[];
  selectedPhotoIds?: string[];
  photoBytesById?: Record<string, number>;
}): SelectionSizeEstimate {
  const safeTotalBytes =
    Number.isFinite(input.totalBytes) && input.totalBytes > 0 ? input.totalBytes : 0;

  if (input.scope === "all") {
    return {
      originalBytes: safeTotalBytes,
      webBytes: estimateWebBytes(safeTotalBytes),
      isOriginalApproximate: false,
    };
  }

  const targetIds = input.scope === "selected" ? (input.selectedPhotoIds ?? []) : input.favoriteIds;
  const subsetCount = targetIds.length;
  if (subsetCount === 0) {
    return { originalBytes: 0, webBytes: 0, isOriginalApproximate: false };
  }

  let knownBytes = 0;
  let knownCount = 0;

  if (input.photoBytesById) {
    for (const id of targetIds) {
      const size = input.photoBytesById[id];
      if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
        knownBytes += size;
        knownCount += 1;
      }
    }
  }

  const unknownCount = subsetCount - knownCount;
  if (unknownCount === 0) {
    return {
      originalBytes: knownBytes,
      webBytes: estimateWebBytes(knownBytes),
      isOriginalApproximate: false,
    };
  }

  const avgBytes =
    input.totalCount > 0 && safeTotalBytes > 0 ? safeTotalBytes / input.totalCount : 0;
  const estimatedOriginal = Math.round(knownBytes + unknownCount * avgBytes);

  return {
    originalBytes: estimatedOriginal,
    webBytes: estimateWebBytes(estimatedOriginal),
    isOriginalApproximate: avgBytes > 0,
  };
}

export function evaluateArchiveLimit(input: {
  selectedCount: number;
  originalBytes: number;
  estimatedBytes: number;
}): ArchiveLimitStatus {
  const exceedsPhotoLimit = input.selectedCount > MAX_ZIP_PHOTOS;
  // Server `buildArchivePlan` enforces the 2 GB cap on stored original bytes for both qualities.
  const exceedsByteLimit = input.originalBytes > MAX_ZIP_BYTES;
  const blocked = exceedsPhotoLimit || exceedsByteLimit;
  const isLarge =
    !blocked &&
    (input.selectedCount > LARGE_ARCHIVE_PHOTOS || input.estimatedBytes >= LARGE_ARCHIVE_BYTES);

  return { exceedsPhotoLimit, exceedsByteLimit, blocked, isLarge };
}

export interface ShareDownloadDialogProps {
  open: boolean;
  onClose: () => void;
  slug: string;
  mode: ShareMode;
  allowedQualities: DownloadQuality[];
  totalCount: number;
  totalBytes?: number;
  favoriteIds: string[];
  selectedPhotoIds?: string[];
  initialScope?: ShareDownloadDialogScope;
  photoBytesById?: Record<string, number>;
}

export function ShareDownloadDialog({
  open,
  onClose,
  slug,
  mode,
  allowedQualities,
  totalCount,
  totalBytes = 0,
  favoriteIds,
  selectedPhotoIds = [],
  initialScope,
  photoBytesById,
}: ShareDownloadDialogProps) {
  const defaultQuality: DownloadQuality = allowedQualities.includes("original")
    ? "original"
    : (allowedQualities[0] ?? "web");

  const hasFavorites = favoriteIds.length > 0;
  const hasSelection = selectedPhotoIds.length > 0;
  const defaultScope: ShareDownloadDialogScope =
    initialScope === "selected" && hasSelection
      ? "selected"
      : initialScope === "favorites" && hasFavorites
        ? "favorites"
        : "all";

  const [quality, setQuality] = useState<DownloadQuality>(defaultQuality);
  const [scope, setScope] = useState<ShareDownloadDialogScope>(defaultScope);

  const activeScope: ShareDownloadDialogScope =
    scope === "selected" && hasSelection
      ? "selected"
      : scope === "favorites" && hasFavorites
        ? "favorites"
        : "all";
  const selectedCount =
    activeScope === "selected"
      ? selectedPhotoIds.length
      : activeScope === "favorites"
        ? favoriteIds.length
        : totalCount;

  const sizeEstimate = estimateSelectionBytes({
    scope: activeScope,
    totalCount,
    totalBytes,
    favoriteIds,
    selectedPhotoIds,
    photoBytesById,
  });

  const activeEstimatedBytes =
    quality === "web" ? sizeEstimate.webBytes : sizeEstimate.originalBytes;
  const limitStatus = evaluateArchiveLimit({
    selectedCount,
    originalBytes: sizeEstimate.originalBytes,
    estimatedBytes: activeEstimatedBytes,
  });

  const qualityOptions = [
    {
      value: "original" as const,
      label: "Original — full resolution",
      hint: "Full-resolution files directly from the archive.",
      sizeLabel:
        sizeEstimate.originalBytes > 0
          ? `${sizeEstimate.isOriginalApproximate ? "~" : ""}${formatShareBytes(sizeEstimate.originalBytes)}`
          : null,
      disabled: !allowedQualities.includes("original"),
    },
    {
      value: "web" as const,
      label: "Web 2048px — smaller",
      hint: "Fast-downloading JPEG copies sized for sharing and screens.",
      sizeLabel: sizeEstimate.webBytes > 0 ? `~${formatShareBytes(sizeEstimate.webBytes)}` : null,
      disabled: !allowedQualities.includes("web"),
    },
  ].filter((opt) => !opt.disabled);

  const archiveScope: DownloadScope = activeScope === "favorites" ? "favorites" : "all";
  const params = new URLSearchParams({
    quality,
    scope: archiveScope,
  });

  if (activeScope === "selected") {
    params.set("ids", selectedPhotoIds.join(","));
  } else if (activeScope === "favorites" && mode !== "magic_link") {
    params.set("ids", favoriteIds.join(","));
  }

  const downloadUrl = `/api/share/${encodeURIComponent(slug)}/download.zip?${params.toString()}`;
  const canDownload = selectedCount > 0 && qualityOptions.length > 0 && !limitStatus.blocked;

  const limitReason =
    limitStatus.exceedsPhotoLimit && limitStatus.exceedsByteLimit
      ? `This selection (${selectedCount} photos, ${formatShareBytes(sizeEstimate.originalBytes)}) exceeds the single-ZIP limit of ${MAX_ZIP_PHOTOS} photos and 2 GB.`
      : limitStatus.exceedsPhotoLimit
        ? `This selection (${selectedCount} photos) exceeds the single-ZIP limit of ${MAX_ZIP_PHOTOS} photos.`
        : `This selection (${formatShareBytes(sizeEstimate.originalBytes)}) exceeds the 2 GB single-ZIP limit.`;

  const perFileGuidance =
    activeScope === "all" && hasFavorites
      ? `Download photos individually from the gallery or lightbox, or switch to Favorites (${favoriteIds.length}) for a smaller ZIP.`
      : "Download photos individually from the gallery or lightbox, or heart a smaller Favorites selection for a ZIP.";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Download archive"
      description="Choose image quality and which photos to include in your ZIP archive."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {canDownload ? (
            <a
              href={downloadUrl}
              download
              onClick={onClose}
              className="ui-btn ui-btn-primary ui-btn-md"
            >
              <span className="ui-btn-label">Download ZIP ({selectedCount})</span>
            </a>
          ) : (
            <Button variant="primary" disabled>
              Download ZIP ({selectedCount})
            </Button>
          )}
        </>
      }
    >
      <div className="share-download-form">
        {qualityOptions.length > 0 && (
          <fieldset className="share-dl-section">
            <legend className="share-dl-legend">Quality</legend>
            <div className="share-dl-quality-list">
              {qualityOptions.map((opt) => {
                const isSelected = quality === opt.value;
                const inputId = `download-quality-${opt.value}`;
                return (
                  <label
                    key={opt.value}
                    htmlFor={inputId}
                    className={`share-dl-quality-option ${isSelected ? "is-selected" : ""}`.trim()}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name="download-quality"
                      value={opt.value}
                      checked={isSelected}
                      onChange={() => setQuality(opt.value)}
                      className="ui-radio-input"
                    />
                    <span className="share-dl-quality-copy">
                      <span className="share-dl-quality-label">{opt.label}</span>
                      <span className="share-dl-quality-hint">{opt.hint}</span>
                    </span>
                    {opt.sizeLabel && (
                      <span className="share-dl-quality-size">{opt.sizeLabel}</span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <fieldset className="share-dl-section">
          <legend className="share-dl-legend">Scope</legend>
          <div className={`share-dl-scope-bar ${hasSelection ? "has-selection" : ""}`.trim()}>
            <label
              htmlFor="download-scope-all"
              className={`share-dl-scope-option ${activeScope === "all" ? "is-selected" : ""}`.trim()}
            >
              <input
                id="download-scope-all"
                type="radio"
                name="download-scope"
                value="all"
                checked={activeScope === "all"}
                onChange={() => setScope("all")}
                className="share-dl-sr-radio"
              />
              <span>All photos ({totalCount})</span>
            </label>

            <label
              htmlFor="download-scope-favorites"
              className={`share-dl-scope-option ${activeScope === "favorites" ? "is-selected" : ""} ${!hasFavorites ? "is-disabled" : ""}`.trim()}
            >
              <input
                id="download-scope-favorites"
                type="radio"
                name="download-scope"
                value="favorites"
                checked={activeScope === "favorites"}
                disabled={!hasFavorites}
                onChange={() => setScope("favorites")}
                className="share-dl-sr-radio"
              />
              <span>Favorites ({favoriteIds.length})</span>
            </label>

            {hasSelection && (
              <label
                htmlFor="download-scope-selected"
                className={`share-dl-scope-option ${activeScope === "selected" ? "is-selected" : ""}`.trim()}
              >
                <input
                  id="download-scope-selected"
                  type="radio"
                  name="download-scope"
                  value="selected"
                  checked={activeScope === "selected"}
                  onChange={() => setScope("selected")}
                  className="share-dl-sr-radio"
                />
                <span>Selected ({selectedPhotoIds.length})</span>
              </label>
            )}
          </div>
        </fieldset>

        {limitStatus.blocked ? (
          <Alert tone="warning" title="Selection exceeds single-ZIP limit">
            {limitReason} {perFileGuidance}
          </Alert>
        ) : (
          selectedCount > 0 && (
            <div className="share-dl-summary" role="status">
              <svg
                className="share-dl-summary-icon"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="9" cy="9" r="7.25" stroke="currentColor" strokeWidth="1.5" />
                <path
                  d="M9 8v4.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <circle cx="9" cy="5.6" r="0.9" fill="currentColor" />
              </svg>
              <span>
                {selectedCount} {selectedCount === 1 ? "photo" : "photos"}
                {activeEstimatedBytes > 0
                  ? `, about ${formatShareBytes(activeEstimatedBytes)}`
                  : ""}
                .{" "}
                {limitStatus.isLarge
                  ? "The ZIP streams while you wait — keep this tab open."
                  : "The ZIP streams directly to your browser."}
              </span>
            </div>
          )
        )}
      </div>
    </Dialog>
  );
}
