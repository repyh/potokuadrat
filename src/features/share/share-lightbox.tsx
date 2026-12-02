"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";

import { formatBytes as formatByteCount } from "@/contracts/format";
import type { Photo } from "@/contracts/album";
import type { DownloadQuality } from "@/contracts/share";

import { buildShareThumbSrcSet, buildShareThumbUrl } from "./thumb-url";

export interface ShareLightboxProps {
  slug: string;
  photos: Photo[];
  activeIndex: number | null;
  favoriteIds: Set<string>;
  stripMetadata: boolean;
  allowDownload: boolean;
  preferredQuality: DownloadQuality;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onToggleFavorite: (photoId: string) => void;
}

export function buildPhotoViewUrl(slug: string, photoId: string): string {
  return `/api/share/${encodeURIComponent(slug)}/photos/${encodeURIComponent(photoId)}/view`;
}

/**
 * Tracks deduplicated lightbox photo-view keys within a single open session.
 * Returns true the first time a (slug, photoId) pair is seen and records it.
 */
export function shouldRecordPhotoView(
  recordedKeys: Set<string>,
  slug: string,
  photoId: string,
): boolean {
  const key = `${slug}:${photoId}`;
  if (recordedKeys.has(key)) {
    return false;
  }
  recordedKeys.add(key);
  return true;
}

/**
 * Fires a best-effort analytics beacon for a lightbox photo view.
 * Never throws on network or HTTP failures.
 */
export async function recordSharePhotoView(
  slug: string,
  photoId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(buildPhotoViewUrl(slug, photoId), {
      method: "POST",
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

function formatOptionalBytes(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) {
    return null;
  }
  return formatByteCount(bytes);
}

export function ShareLightbox({
  slug,
  photos,
  activeIndex,
  favoriteIds,
  stripMetadata,
  allowDownload,
  preferredQuality,
  onClose,
  onNavigate,
  onToggleFavorite,
}: ShareLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const recordedViewsRef = useRef<Set<string>>(new Set());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [imageState, setImageState] = useState<{
    key: string;
    status: "loaded" | "error";
  } | null>(null);
  const photo = activeIndex !== null ? photos[activeIndex] ?? null : null;

  useEffect(() => {
    if (!photo) {
      recordedViewsRef.current.clear();
      return;
    }

    if (shouldRecordPhotoView(recordedViewsRef.current, slug, photo.id)) {
      void recordSharePhotoView(slug, photo.id);
    }
  }, [photo, slug]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) {
      return;
    }
    if (photo && !el.open) {
      previousFocusRef.current = document.activeElement;
      el.showModal();
    } else if (!photo && el.open) {
      el.close();
    }
  }, [photo]);

  useEffect(() => {
    return () => {
      const previous = previousFocusRef.current;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  useEffect(() => {
    if (activeIndex === null) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)
      ) {
        return;
      }

      if (event.key === "ArrowLeft" && activeIndex > 0) {
        event.preventDefault();
        onNavigate(activeIndex - 1);
      } else if (event.key === "ArrowRight" && activeIndex < photos.length - 1) {
        event.preventDefault();
        onNavigate(activeIndex + 1);
      } else if (event.key === "Home" && activeIndex > 0) {
        event.preventDefault();
        onNavigate(0);
      } else if (event.key === "End" && activeIndex < photos.length - 1) {
        event.preventDefault();
        onNavigate(photos.length - 1);
      } else if ((event.key === "f" || event.key === "F") && photo) {
        event.preventDefault();
        onToggleFavorite(photo.id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, onNavigate, onToggleFavorite, photo, photos.length]);

  useEffect(() => {
    if (activeIndex === null) {
      return;
    }

    const neighborIndices = [activeIndex - 1, activeIndex + 1].filter(
      (idx) => idx >= 0 && idx < photos.length,
    );
    for (const idx of neighborIndices) {
      const neighbor = photos[idx];
      if (neighbor) {
        const img = new window.Image();
        img.src = buildShareThumbUrl(slug, neighbor.id, 1600, stripMetadata);
      }
    }
  }, [activeIndex, photos, slug, stripMetadata]);

  if (!photo || activeIndex === null) {
    return <dialog ref={dialogRef} className="share-lightbox" aria-label="Photo preview" />;
  }

  const isFav = favoriteIds.has(photo.id);
  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < photos.length - 1;
  const sizeLabel = formatOptionalBytes(photo.bytes);
  const dimsLabel =
    photo.width && photo.height ? `${photo.width} × ${photo.height}` : null;
  const downloadHref = `/s/${encodeURIComponent(slug)}/download/${encodeURIComponent(photo.id)}?quality=${preferredQuality}`;
  const imageKey = `${slug}:${photo.id}:${stripMetadata ? "clean" : "raw"}:${retryTick}`;
  const resolvedImageStatus =
    photo.thumbStatus === "failed" || photo.thumbStatus === "missing"
      ? "error"
      : imageState?.key === imageKey
        ? imageState.status
        : "loading";

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0];
    if (!touch) {
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) {
      return;
    }

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.2) {
      return;
    }
    if (dx < 0 && hasNext) {
      onNavigate(activeIndex + 1);
    } else if (dx > 0 && hasPrev) {
      onNavigate(activeIndex - 1);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className="share-lightbox"
      aria-label={photo.name}
    >
      <div className="share-lightbox-shell">
        <span className="ui-sr-only" role="status" aria-live="polite">
          {`Photo ${activeIndex + 1} of ${photos.length}: ${photo.name}`}
        </span>
        <header className="share-lightbox-bar">
          <div className="share-lightbox-meta">
            <span className="share-lightbox-count tabular-nums">
              {activeIndex + 1} / {photos.length}
            </span>
            <span className="share-lightbox-name">{photo.name}</span>
            {(dimsLabel || sizeLabel) && (
              <span className="share-lightbox-specs tabular-nums">
                {[dimsLabel, sizeLabel].filter(Boolean).join(" · ")}
              </span>
            )}
          </div>

          <div className="share-lightbox-actions">
            <button
              type="button"
              onClick={() => onToggleFavorite(photo.id)}
              aria-pressed={isFav}
              className={`share-lightbox-btn ${isFav ? "is-active" : ""}`.trim()}
            >
              {isFav ? "Favorited" : "Favorite"}
            </button>

            {allowDownload && (
              <a
                href={downloadHref}
                download
                className="share-lightbox-btn share-lightbox-btn-primary"
              >
                Download
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="share-lightbox-btn"
            >
              Close
            </button>
          </div>
        </header>

        <div
          className="share-lightbox-stage"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
            }
          }}
        >
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => onNavigate(activeIndex - 1)}
            aria-label="Previous photo"
            className="share-lightbox-nav share-lightbox-prev"
          >
            ←
          </button>

          {resolvedImageStatus === "error" ? (
            <div className="share-lightbox-error" role="alert">
              <p>Preview unavailable for this photograph.</p>
              <div className="share-lightbox-error-actions">
                <button
                  type="button"
                  onClick={() => setRetryTick((prev) => prev + 1)}
                  className="share-lightbox-btn"
                >
                  Retry preview
                </button>
                {allowDownload && (
                  <a
                    href={downloadHref}
                    download
                    className="share-lightbox-btn share-lightbox-btn-primary"
                  >
                    Download file
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div
              className="share-lightbox-media"
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  onClose();
                }
              }}
            >
              {resolvedImageStatus === "loading" && (
                <div className="share-lightbox-loading" role="status" aria-live="polite">
                  Loading photo…
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={imageKey}
                src={buildShareThumbUrl(slug, photo.id, 1600, stripMetadata)}
                srcSet={buildShareThumbSrcSet(slug, photo.id, stripMetadata, [800, 1600])}
                sizes="100vw"
                alt={photo.name}
                decoding="async"
                onLoad={() => setImageState({ key: imageKey, status: "loaded" })}
                onError={() => setImageState({ key: imageKey, status: "error" })}
                className={`share-lightbox-img ${resolvedImageStatus === "loading" ? "is-loading" : ""}`.trim()}
              />
            </div>
          )}

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => onNavigate(activeIndex + 1)}
            aria-label="Next photo"
            className="share-lightbox-nav share-lightbox-next"
          >
            →
          </button>
        </div>
      </div>
    </dialog>
  );
}
