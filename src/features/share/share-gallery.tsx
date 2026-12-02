"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import dynamic from "next/dynamic";

import type { Photo, PhotoFilter, PhotoPage, PhotoSort } from "@/contracts/album";
import type { DownloadQuality, GalleryAlbum, SharePolicy } from "@/contracts/share";
import { BrandMark } from "@/components/brand-mark";
import { Alert, Button, EmptyState, Select } from "@/components/ui";

import { formatShareBytes } from "./format-bytes";
import { countFavorites, loadAllRemainingPhotos, resolveGalleryTotal } from "./gallery-pages";
import {
  buildSelectedArchiveUrl,
  distributeMasonryColumns,
  formatPhotoAspectRatio,
  getUnfavoritedSelectedIds,
  resolveMasonryColumnCount,
  resolvePhotoAspectRatio,
  selectAllVisibleIds,
  toggleSelectedId,
  useMasonryColumnCount,
} from "./masonry";
import {
  estimateSelectionBytes,
  evaluateArchiveLimit,
  type ShareDownloadDialogScope,
} from "./share-download-dialog";
import { ShareGridSkeleton } from "./share-grid-skeleton";
import {
  buildShareThumbSrcSet,
  buildShareThumbUrl,
  resolveShareThumbMode,
  type ShareThumbMode,
} from "./thumb-url";
import { useShareFavorites } from "./use-share-favorites";
import "./client-gate-dialog.css";
import "./share-gallery-wireframe.css";

export {
  buildSelectedArchiveUrl,
  buildShareThumbSrcSet,
  buildShareThumbUrl,
  distributeMasonryColumns,
  formatPhotoAspectRatio,
  formatShareBytes,
  getUnfavoritedSelectedIds,
  resolveMasonryColumnCount,
  resolvePhotoAspectRatio,
  resolveShareThumbMode,
  selectAllVisibleIds,
  toggleSelectedId,
  type ShareThumbMode,
};

export function isShareThumbUnavailable(
  thumbStatus: Photo["thumbStatus"],
  imageFailed: boolean,
): boolean {
  return thumbStatus === "failed" || thumbStatus === "missing" || imageFailed;
}

const ShareLightbox = dynamic(
  () => import("./share-lightbox").then((mod) => mod.ShareLightbox),
  { ssr: false },
);

const ShareDownloadDialog = dynamic(
  () => import("./share-download-dialog").then((mod) => mod.ShareDownloadDialog),
  { ssr: false },
);

interface SharePhotoTileProps {
  slug: string;
  photo: Photo;
  index: number;
  isFavorite: boolean;
  selectMode: boolean;
  isSelected: boolean;
  stripMetadata: boolean;
  showDownloadCta: boolean;
  preferredQuality: DownloadQuality;
  onOpen: (index: number) => void;
  onToggleFavorite: (photoId: string) => void;
  onToggleSelect: (photoId: string) => void;
}

export const SharePhotoTile = memo(function SharePhotoTile({
  slug,
  photo,
  index,
  isFavorite,
  selectMode,
  isSelected,
  stripMetadata,
  showDownloadCta,
  preferredQuality,
  onOpen,
  onToggleFavorite,
  onToggleSelect,
}: SharePhotoTileProps) {
  const aspectRatio = formatPhotoAspectRatio(photo);
  const thumbKey = `${slug}:${photo.id}:${stripMetadata ? "clean" : "raw"}`;
  const [failedThumbKey, setFailedThumbKey] = useState<string | null>(null);
  const showFallback = isShareThumbUnavailable(photo.thumbStatus, failedThumbKey === thumbKey);

  const handleMediaClick = () => {
    if (selectMode) {
      onToggleSelect(photo.id);
      return;
    }
    onOpen(index);
  };

  return (
    <article
      className={`share-tile ${selectMode ? "is-select-mode" : ""} ${isSelected ? "is-selected" : ""}`.trim()}
    >
      {selectMode && (
        <button
          type="button"
          role="checkbox"
          aria-checked={isSelected}
          aria-label={isSelected ? `Deselect ${photo.name}` : `Select ${photo.name}`}
          onClick={() => onToggleSelect(photo.id)}
          className="share-tile-select-btn"
        >
          {isSelected && (
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.25 8.5 6.5 11.75 12.75 4.75"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      )}

      <button
        type="button"
        onClick={handleMediaClick}
        className="share-tile-media"
        style={{ aspectRatio }}
        aria-label={
          selectMode
            ? `${isSelected ? "Deselect" : "Select"} ${photo.name}`
            : `Open ${photo.name}`
        }
      >
        {showFallback ? (
          <span className="share-tile-fallback" data-testid="share-tile-fallback">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="share-tile-fallback-icon"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" stroke="currentColor" strokeWidth="1.5" />
              <path
                d="M3 16l5-5 4 4 3-3 6 5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M4 20 20 4"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="share-tile-fallback-title">
              {photo.thumbStatus === "missing" ? "File unavailable" : "Preview unavailable"}
            </span>
            <span className="share-tile-fallback-name" title={photo.name}>
              {photo.name}
            </span>
            <span className="share-tile-fallback-note">
              {showDownloadCta
                ? "Open to view details or download directly."
                : "Open to inspect photo details."}
            </span>
          </span>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={buildShareThumbUrl(slug, photo.id, 400, stripMetadata)}
              srcSet={buildShareThumbSrcSet(slug, photo.id, stripMetadata)}
              sizes="(max-width: 640px) 50vw, (max-width: 920px) 33vw, 25vw"
              width={photo.width ?? undefined}
              height={photo.height ?? undefined}
              alt={photo.name}
              loading={index < 4 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
              decoding="async"
              onError={() => setFailedThumbKey(thumbKey)}
              className="share-tile-img"
            />
          </>
        )}
      </button>

      {!showFallback && (
        <div className="share-tile-caption" aria-hidden="true">
          {photo.name}
        </div>
      )}

      <div className="share-tile-overlay">
        <button
          type="button"
          onClick={() => onToggleFavorite(photo.id)}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? `Remove ${photo.name} from favorites` : `Favorite ${photo.name}`}
          className={`share-fav-btn ${isFavorite ? "is-active" : ""}`.trim()}
        >
          <svg viewBox="0 0 20 20" fill={isFavorite ? "currentColor" : "none"} aria-hidden="true">
            <path
              d="M10 17.25s-6.5-4.1-6.5-9.05A3.7 3.7 0 0 1 7.2 4.5c1.25 0 2.25.63 2.8 1.56A3.4 3.4 0 0 1 12.8 4.5a3.7 3.7 0 0 1 3.7 3.7c0 4.95-6.5 9.05-6.5 9.05Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {showDownloadCta && !selectMode && (
          <a
            href={`/s/${encodeURIComponent(slug)}/download/${encodeURIComponent(photo.id)}?quality=${preferredQuality}`}
            download
            aria-label={`Download ${photo.name}`}
            className="share-dl-btn"
          >
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M10 3.5v9.25m0 0-3.5-3.5M10 12.75l3.5-3.5M4 15.75h12"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
        )}
      </div>
    </article>
  );
});

export interface ShareGalleryProps {
  slug: string;
  album: GalleryAlbum;
  policy: SharePolicy;
  initialPage: PhotoPage;
  initialFavoriteIds?: string[];
  brandTitle?: string;
  brandLogo?: string | null;
}

export const FILTER_LABELS: Record<PhotoFilter, string> = {
  all: "All",
  favorites: "Favorites",
  landscape: "Landscape",
  portrait: "Portrait",
};

const FILTER_KEYS: PhotoFilter[] = ["all", "favorites", "landscape", "portrait"];

export const SORT_LABELS: Record<PhotoSort, string> = {
  manual: "Manual",
  name: "Name",
  taken: "Date taken",
};

export function resolvePreferredQuality(allowedQualities: DownloadQuality[]): DownloadQuality {
  return allowedQualities.includes("original") ? "original" : (allowedQualities[0] ?? "web");
}

export function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) {
    return null;
  }
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function ShareGallery({
  slug,
  album,
  policy,
  initialPage,
  initialFavoriteIds = [],
  brandTitle,
  brandLogo = null,
}: ShareGalleryProps) {
  const [filter, setFilter] = useState<PhotoFilter>("all");
  const [sort, setSort] = useState<PhotoSort>("manual");
  const [photos, setPhotos] = useState<Photo[]>(initialPage.photos);
  const [allPhotos, setAllPhotos] = useState<Photo[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [filterTotal, setFilterTotal] = useState<number>(initialPage.total);
  const [loadingFilter, setLoadingFilter] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadScope, setDownloadScope] = useState<ShareDownloadDialogScope>("all");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchFavoriting, setBatchFavoriting] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const filterRequestRef = useRef(0);
  const filterTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const columnCount = useMasonryColumnCount();
  const { favoriteIds, favoriteList, toggleFavorite, favoriteMany, error: favoriteError } =
    useShareFavorites(slug, policy.mode, initialFavoriteIds);

  const preferredQuality: DownloadQuality = resolvePreferredQuality(policy.allowedQualities);
  const resolvedBrandTitle = brandTitle?.trim() || album.branding?.title?.trim() || "Potokuadrat";
  const resolvedBrandLogo = brandLogo ?? album.branding?.logo ?? null;

  const visiblePhotos = useMemo(() => {
    if (filter === "favorites") {
      return photos.filter((photo) => favoriteIds.has(photo.id));
    }
    return photos;
  }, [favoriteIds, filter, photos]);

  const masonryColumns = useMemo(
    () => distributeMasonryColumns(visiblePhotos, columnCount, resolvePhotoAspectRatio),
    [columnCount, visiblePhotos],
  );

  // Once every album page is cached, the local favorite count is exact. Before that,
  // public/password shares may only have the local set, which #51 allows as a total.
  const favoriteCount = useMemo(
    () => (allPhotos ? countFavorites(allPhotos, favoriteIds) : favoriteIds.size),
    [allPhotos, favoriteIds],
  );

  const displayedTotal = resolveGalleryTotal({
    filter,
    mode: policy.mode,
    serverTotal: filterTotal,
    favoriteCount,
  });

  const requestPhotoPage = useCallback(
    async (
      filterValue: PhotoFilter,
      sortValue: PhotoSort,
      cursor: string | null,
      fallback: string,
    ): Promise<PhotoPage> => {
      const params = new URLSearchParams({
        filter: filterValue,
        sort: sortValue,
        limit: "50",
      });
      if (cursor) {
        params.set("cursor", cursor);
      }

      const response = await fetch(
        `/api/share/${encodeURIComponent(slug)}/photos?${params.toString()}`,
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? fallback);
      }

      return (await response.json()) as PhotoPage;
    },
    [slug],
  );

  const loadSelection = useCallback(
    async (nextFilter: PhotoFilter, nextSort: PhotoSort, resetCache: boolean) => {
      const requestId = ++filterRequestRef.current;
      const isCurrent = () => requestId === filterRequestRef.current;

      setFetchError(null);
      setLightboxIndex(null);
      if (resetCache) {
        setAllPhotos(null);
      }

      if (nextFilter === "all" && nextSort === "manual") {
        setPhotos(initialPage.photos);
        setNextCursor(initialPage.nextCursor);
        setFilterTotal(initialPage.total);
        setLoadingFilter(false);
        return;
      }

      // For public/password favorites, load every album page once so the local
      // filter covers the whole share in the active sort order.
      if (nextFilter === "favorites" && policy.mode !== "magic_link") {
        if (!resetCache && allPhotos) {
          setPhotos(allPhotos);
          setNextCursor(null);
          setLoadingFilter(false);
          return;
        }

        if (nextSort === "manual" && !initialPage.nextCursor) {
          setAllPhotos(initialPage.photos);
          setPhotos(initialPage.photos);
          setNextCursor(null);
          setLoadingFilter(false);
          return;
        }

        setLoadingFilter(true);
        try {
          const seedPage =
            nextSort === "manual"
              ? initialPage
              : await requestPhotoPage(
                  "all",
                  nextSort,
                  null,
                  "Unable to load sorted photos for favorites.",
                );
          if (!isCurrent()) {
            return;
          }
          const loaded = await loadAllRemainingPhotos(seedPage, (cursor) =>
            requestPhotoPage("all", nextSort, cursor, "Unable to load all photos for favorites."),
          );
          if (!isCurrent()) {
            return;
          }
          setAllPhotos(loaded);
          setPhotos(loaded);
          setNextCursor(null);
        } catch (error) {
          if (!isCurrent()) {
            return;
          }
          setFetchError(
            error instanceof Error
              ? error.message
              : "Unable to load all photos for favorites.",
          );
        } finally {
          if (isCurrent()) {
            setLoadingFilter(false);
          }
        }
        return;
      }

      setLoadingFilter(true);
      try {
        const page = await requestPhotoPage(
          nextFilter,
          nextSort,
          null,
          "Unable to filter photos right now.",
        );
        if (!isCurrent()) {
          return;
        }
        setPhotos(page.photos);
        setNextCursor(page.nextCursor);
        setFilterTotal(page.total);
      } catch (error) {
        if (!isCurrent()) {
          return;
        }
        setFetchError(error instanceof Error ? error.message : "Unable to load filtered photos.");
      } finally {
        if (isCurrent()) {
          setLoadingFilter(false);
        }
      }
    },
    [allPhotos, initialPage, policy.mode, requestPhotoPage],
  );

  const handleFilterChange = useCallback(
    async (nextFilter: PhotoFilter) => {
      setFilter(nextFilter);
      setMobileMenuOpen(false);
      await loadSelection(nextFilter, sort, false);
    },
    [loadSelection, sort],
  );

  const handleSortChange = useCallback(
    async (nextSort: PhotoSort) => {
      setSort(nextSort);
      await loadSelection(filter, nextSort, true);
    },
    [filter, loadSelection],
  );

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) {
      return;
    }

    const requestId = filterRequestRef.current;
    setLoadingMore(true);
    setFetchError(null);

    const serverFilter: PhotoFilter =
      filter === "favorites" && policy.mode !== "magic_link" ? "all" : filter;

    try {
      const page = await requestPhotoPage(
        serverFilter,
        sort,
        nextCursor,
        "Unable to load more photos.",
      );
      if (requestId !== filterRequestRef.current) {
        return;
      }
      setPhotos((prev) => [...prev, ...page.photos]);
      setNextCursor(page.nextCursor);
      setFilterTotal(page.total);
    } catch (error) {
      if (requestId !== filterRequestRef.current) {
        return;
      }
      setFetchError(error instanceof Error ? error.message : "Unable to load more photos.");
    } finally {
      setLoadingMore(false);
    }
  }, [filter, loadingMore, nextCursor, policy.mode, requestPhotoPage, sort]);

  const handleToggleFavorite = useCallback(
    async (photoId: string) => {
      const wasFavorite = favoriteIds.has(photoId);
      const saved = await toggleFavorite(photoId);

      // Magic-link favorites are server-filtered; keep the denominator in step when
      // one is removed from the open Favorites view. Public/password totals come from
      // the cached album and update automatically.
      if (saved && wasFavorite && filter === "favorites" && policy.mode === "magic_link") {
        setFilterTotal((total) => Math.max(0, total - 1));
      }
    },
    [favoriteIds, filter, policy.mode, toggleFavorite],
  );

  const handleFavoriteClick = useCallback(
    (photoId: string) => {
      void handleToggleFavorite(photoId);
    },
    [handleToggleFavorite],
  );

  const handleToggleSelectMode = useCallback(() => {
    setSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
    setMobileMenuOpen(false);
  }, []);

  const handleTogglePhotoSelect = useCallback((photoId: string) => {
    setSelectedIds((prev) => toggleSelectedId(prev, photoId));
  }, []);

  const handleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => selectAllVisibleIds(prev, visiblePhotos));
  }, [visiblePhotos]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const selectedList = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const unfavoritedSelectedIds = useMemo(
    () => getUnfavoritedSelectedIds(selectedIds, favoriteIds),
    [favoriteIds, selectedIds],
  );

  const handleFavoriteSelected = useCallback(async () => {
    if (unfavoritedSelectedIds.length === 0 || batchFavoriting) {
      return;
    }
    setBatchFavoriting(true);
    try {
      await favoriteMany(unfavoritedSelectedIds);
    } finally {
      setBatchFavoriting(false);
    }
  }, [batchFavoriting, favoriteMany, unfavoritedSelectedIds]);

  const handleOpenDownloadDialog = useCallback((scope: ShareDownloadDialogScope) => {
    setDownloadScope(scope);
    setDownloadOpen(true);
    setMobileMenuOpen(false);
  }, []);

  const handleFilterKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (index + 1) % FILTER_KEYS.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (index - 1 + FILTER_KEYS.length) % FILTER_KEYS.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = FILTER_KEYS.length - 1;
      }

      if (nextIndex === null) {
        return;
      }

      event.preventDefault();
      const targetFilter = FILTER_KEYS[nextIndex];
      if (targetFilter) {
        void handleFilterChange(targetFilter);
        filterTabRefs.current[nextIndex]?.focus();
      }
    },
    [handleFilterChange],
  );

  const expiryLabel = formatExpiry(policy.expiresAt);
  const showDownloadCta = policy.allowDownload && policy.allowedQualities.length > 0;
  const activeError = fetchError ?? favoriteError;
  const totalSizeLabel = formatShareBytes(album.totalBytes);
  const activeDestination: "photos" | "favorites" | "downloads" = downloadOpen
    ? "downloads"
    : filter === "favorites"
      ? "favorites"
      : "photos";

  const photoBytesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const list of [initialPage.photos, photos, allPhotos ?? []]) {
      for (const photo of list) {
        if (typeof photo.bytes === "number" && Number.isFinite(photo.bytes) && photo.bytes >= 0) {
          map[photo.id] = photo.bytes;
        }
      }
    }
    return map;
  }, [allPhotos, initialPage.photos, photos]);

  const batchSizeEstimate = useMemo(
    () =>
      estimateSelectionBytes({
        scope: "selected",
        totalCount: album.photoCount,
        totalBytes: album.totalBytes,
        favoriteIds: favoriteList,
        selectedPhotoIds: selectedList,
        photoBytesById,
      }),
    [album.photoCount, album.totalBytes, favoriteList, photoBytesById, selectedList],
  );

  const batchLimitStatus = useMemo(
    () =>
      evaluateArchiveLimit({
        selectedCount: selectedList.length,
        originalBytes: batchSizeEstimate.originalBytes,
        estimatedBytes:
          preferredQuality === "web"
            ? batchSizeEstimate.webBytes
            : batchSizeEstimate.originalBytes,
      }),
    [batchSizeEstimate, preferredQuality, selectedList.length],
  );

  const filterCounts: Record<PhotoFilter, number> = {
    all: album.photoCount,
    favorites: favoriteCount,
    landscape: album.orientationCounts.landscape,
    portrait: album.orientationCounts.portrait,
  };

  return (
    <section
      className={`share-c2-shell ${showDownloadCta ? "has-mobile-bar" : ""}`.trim()}
      aria-labelledby="album-heading"
    >
      <a href="#share-gallery-main" className="ui-skip-link">
        Skip to gallery
      </a>
      <header className="share-topbar">
        <div className="share-topbar-inner">
          <div className="share-topbar-left">
            <div className="share-topbar-brand-row">
              <BrandMark title={resolvedBrandTitle} logo={resolvedBrandLogo} />
              <div className="share-topbar-title-group">
                <span className="share-topbar-org">{resolvedBrandTitle}</span>
                <h1 id="album-heading" className="share-topbar-title">
                  {album.title}
                </h1>
              </div>

              <button
                ref={menuBtnRef}
                type="button"
                className="share-topbar-menu-btn"
                aria-label="Gallery menu"
                aria-expanded={mobileMenuOpen}
                aria-controls="share-mobile-drawer"
                onClick={() => setMobileMenuOpen((open) => !open)}
              >
                <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
                  {mobileMenuOpen ? (
                    <path
                      d="M4.5 4.5 13.5 13.5M13.5 4.5l-9 9"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  ) : (
                    <path
                      d="M2.5 4.5h13M2.5 9h13M2.5 13.5h13"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              </button>
            </div>

            <span className="share-topbar-divider" aria-hidden="true" />

            <div className="share-topbar-meta">
              {album.photographerName && (
                <span className="share-topbar-photographer">{album.photographerName}</span>
              )}
              <span className="share-topbar-stats tabular-nums">
                <span>{album.photoCount} photos</span>
                <span aria-hidden="true">·</span>
                <span>{totalSizeLabel}</span>
              </span>
            </div>
          </div>

          <div className="share-topbar-right">
            <nav className="share-topbar-nav" aria-label="Folio destinations">
              <button
                type="button"
                aria-current={activeDestination === "photos" ? "page" : undefined}
                onClick={() => void handleFilterChange("all")}
                className={`share-topbar-dest ${activeDestination === "photos" ? "is-active" : ""}`.trim()}
              >
                <span className="share-topbar-marker" aria-hidden="true" />
                <span>Photos</span>
                <span className="share-topbar-dest-count tabular-nums">{album.photoCount}</span>
              </button>

              <button
                type="button"
                aria-current={activeDestination === "favorites" ? "page" : undefined}
                onClick={() => void handleFilterChange("favorites")}
                className={`share-topbar-dest ${activeDestination === "favorites" ? "is-active" : ""}`.trim()}
              >
                <span className="share-topbar-marker" aria-hidden="true" />
                <span>Favorites</span>
                <span className="share-topbar-dest-count tabular-nums">{favoriteCount}</span>
              </button>

              {showDownloadCta && (
                <button
                  type="button"
                  aria-current={activeDestination === "downloads" ? "page" : undefined}
                  onClick={() => handleOpenDownloadDialog("all")}
                  disabled={album.photoCount === 0}
                  className={`share-topbar-dest ${activeDestination === "downloads" ? "is-active" : ""}`.trim()}
                >
                  <span className="share-topbar-marker" aria-hidden="true" />
                  <span>Downloads</span>
                </button>
              )}
            </nav>

            {showDownloadCta && (
              <Button
                variant="primary"
                size="sm"
                className="share-topbar-download"
                onClick={() => handleOpenDownloadDialog("all")}
                disabled={album.photoCount === 0}
              >
                <span>Download all</span>
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  className="share-topbar-arrow"
                  aria-hidden="true"
                >
                  <path
                    d="M3.25 8h9.5m0 0-3.5-3.5M12.75 8l-3.5 3.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Button>
            )}
          </div>
        </div>

        {mobileMenuOpen && (
          <div id="share-mobile-drawer" className="share-mobile-drawer">
            <nav className="share-mobile-drawer-nav" aria-label="Mobile folio destinations">
              <button
                type="button"
                aria-current={activeDestination === "photos" ? "page" : undefined}
                onClick={() => void handleFilterChange("all")}
                className={`share-topbar-dest ${activeDestination === "photos" ? "is-active" : ""}`.trim()}
              >
                <span className="share-topbar-marker" aria-hidden="true" />
                <span>Photos</span>
                <span className="share-topbar-dest-count tabular-nums">{album.photoCount}</span>
              </button>

              <button
                type="button"
                aria-current={activeDestination === "favorites" ? "page" : undefined}
                onClick={() => void handleFilterChange("favorites")}
                className={`share-topbar-dest ${activeDestination === "favorites" ? "is-active" : ""}`.trim()}
              >
                <span className="share-topbar-marker" aria-hidden="true" />
                <span>Favorites</span>
                <span className="share-topbar-dest-count tabular-nums">{favoriteCount}</span>
              </button>

              {showDownloadCta && (
                <button
                  type="button"
                  onClick={() => handleOpenDownloadDialog("all")}
                  disabled={album.photoCount === 0}
                  className="share-topbar-dest"
                >
                  <span className="share-topbar-marker" aria-hidden="true" />
                  <span>Downloads</span>
                </button>
              )}
            </nav>

            <div className="share-mobile-drawer-controls">
              <button
                type="button"
                aria-pressed={selectMode}
                onClick={handleToggleSelectMode}
                className={`share-select-toggle ${selectMode ? "is-active" : ""}`.trim()}
              >
                <span>{selectMode ? "Done selecting" : "Select"}</span>
              </button>

              <div className="share-sort-select">
                <Select
                  aria-label="Sort photographs (mobile)"
                  value={sort}
                  disabled={loadingFilter}
                  onChange={(event) => void handleSortChange(event.target.value as PhotoSort)}
                  options={(Object.keys(SORT_LABELS) as PhotoSort[]).map((key) => ({
                    value: key,
                    label: SORT_LABELS[key],
                  }))}
                />
              </div>
            </div>
          </div>
        )}
      </header>

      <div id="share-gallery-main" tabIndex={-1} className="share-c2-page">
        <span className="ui-sr-only" role="status" aria-live="polite">
          {loadingFilter
            ? "Updating gallery photographs…"
            : `Showing ${visiblePhotos.length} of ${displayedTotal} photographs`}
        </span>
        <div className="share-gallery-header">
          <div className="share-gallery-heading-group">
            <p className="share-gallery-eyebrow">SHARED GALLERY</p>
            <h2 className="share-gallery-heading">Photos</h2>
            <p className="share-gallery-summary tabular-nums">
              {album.photoCount} photos · {album.orientationCounts.landscape} landscape ·{" "}
              {album.orientationCounts.portrait} portrait
              {expiryLabel ? ` · Available until ${expiryLabel}` : ""}
            </p>
            {album.branding?.welcomeMessage && (
              <p className="share-gallery-welcome">{album.branding.welcomeMessage}</p>
            )}
          </div>

          <div className="share-gallery-actions">
            <button
              type="button"
              aria-pressed={selectMode}
              onClick={handleToggleSelectMode}
              className={`share-select-toggle ${selectMode ? "is-active" : ""}`.trim()}
            >
              <span>Select</span>
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M3 8.5 6.25 11.75 13 4.75"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <div className="share-sort-select">
              <Select
                aria-label="Sort photographs"
                value={sort}
                disabled={loadingFilter}
                onChange={(event) => void handleSortChange(event.target.value as PhotoSort)}
                options={(Object.keys(SORT_LABELS) as PhotoSort[]).map((key) => ({
                  value: key,
                  label: SORT_LABELS[key],
                }))}
              />
            </div>
          </div>
        </div>

        <div className="share-toolbar share-c2-toolbar" role="region" aria-label="Gallery filters">
          <div className="share-filter-row" role="tablist" aria-label="Filter photographs">
            {FILTER_KEYS.map((key, index) => {
              const isActive = filter === key;
              return (
                <button
                  key={key}
                  ref={(el) => {
                    filterTabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  tabIndex={isActive ? 0 : -1}
                  aria-selected={isActive}
                  onClick={() => void handleFilterChange(key)}
                  onKeyDown={(event) => handleFilterKeyDown(event, index)}
                  className={`share-filter-chip ${isActive ? "is-active" : ""}`.trim()}
                >
                  <span>{FILTER_LABELS[key]}</span>
                  <span className="share-filter-count tabular-nums">
                    {filterCounts[key]}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="share-toolbar-count tabular-nums">
            Showing {visiblePhotos.length} of {displayedTotal}
          </p>
        </div>

        {selectMode && (
          <div
            className="share-batch-bar"
            role="region"
            aria-label="Batch selection actions"
            data-testid="share-batch-bar"
          >
            <div className="share-batch-status tabular-nums">
              <span className="share-batch-count">
                {selectedList.length} {selectedList.length === 1 ? "photo" : "photos"} selected
              </span>
              {selectedList.length > 0 && batchSizeEstimate.originalBytes > 0 && (
                <span>
                  ({batchSizeEstimate.isOriginalApproximate ? "~" : ""}
                  {formatShareBytes(batchSizeEstimate.originalBytes)})
                </span>
              )}
              {batchLimitStatus.blocked && (
                <span className="share-batch-limit-note">
                  Exceeds single-ZIP cap (500 photos / 2 GB)
                </span>
              )}
            </div>

            <div className="share-batch-actions">
              <button
                type="button"
                onClick={handleSelectAllVisible}
                disabled={visiblePhotos.length === 0}
                className="share-batch-btn"
              >
                Select visible ({visiblePhotos.length})
              </button>

              <button
                type="button"
                onClick={() => void handleFavoriteSelected()}
                disabled={
                  selectedList.length === 0 ||
                  unfavoritedSelectedIds.length === 0 ||
                  batchFavoriting
                }
                className="share-batch-btn"
              >
                {batchFavoriting
                  ? "Saving favorites…"
                  : unfavoritedSelectedIds.length > 0
                    ? `Favorite selected (${unfavoritedSelectedIds.length})`
                    : "Favorite selected"}
              </button>

              {showDownloadCta && (
                <button
                  type="button"
                  onClick={() => handleOpenDownloadDialog("selected")}
                  disabled={selectedList.length === 0}
                  className="share-batch-btn share-batch-btn-primary"
                >
                  Download selected ZIP
                </button>
              )}

              <button
                type="button"
                onClick={handleClearSelection}
                disabled={selectedList.length === 0}
                className="share-batch-btn"
              >
                Clear selection
              </button>

              <button
                type="button"
                onClick={handleToggleSelectMode}
                className="share-batch-btn"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {activeError && (
          <Alert tone="danger" title="Something went wrong">
            {activeError}
          </Alert>
        )}

        {loadingFilter ? (
          <ShareGridSkeleton label="Loading photographs" />
        ) : visiblePhotos.length === 0 ? (
          <EmptyState
            title={
              filter === "favorites"
                ? "No favorite photos yet"
                : "No photographs match this filter"
            }
            description={
              filter === "favorites"
                ? "Tap the heart button on any photograph to build your favorites selection."
                : "Try switching back to All photographs to view the full folio."
            }
            action={
              filter !== "all" ? (
                <Button variant="secondary" onClick={() => void handleFilterChange("all")}>
                  Show all photos
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div
              className="share-grid share-masonry"
              style={{ "--masonry-cols": columnCount } as CSSProperties}
              data-masonry-columns={columnCount}
            >
              {masonryColumns.map((column, colIndex) => (
                <div key={colIndex} className="share-masonry-col">
                  {column.map(({ item: photo, index }) => (
                    <SharePhotoTile
                      key={photo.id}
                      slug={slug}
                      photo={photo}
                      index={index}
                      isFavorite={favoriteIds.has(photo.id)}
                      selectMode={selectMode}
                      isSelected={selectedIds.has(photo.id)}
                      stripMetadata={policy.stripMetadata}
                      showDownloadCta={showDownloadCta}
                      preferredQuality={preferredQuality}
                      onOpen={setLightboxIndex}
                      onToggleFavorite={handleFavoriteClick}
                      onToggleSelect={handleTogglePhotoSelect}
                    />
                  ))}
                </div>
              ))}
            </div>

            {nextCursor && (
              <div className="share-load-more">
                <Button
                  variant="secondary"
                  loading={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  Load more photos
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="share-mobile-bar share-c3-mobile-bar" role="region" aria-label="Mobile actions">
        <button
          type="button"
          onClick={() => void handleFilterChange(filter === "favorites" ? "all" : "favorites")}
          aria-pressed={filter === "favorites"}
          className={`share-mobile-fav-btn tabular-nums ${filter === "favorites" ? "is-active" : ""}`.trim()}
        >
          <svg
            viewBox="0 0 20 20"
            fill={favoriteCount > 0 ? "currentColor" : "none"}
            aria-hidden="true"
          >
            <path
              d="M10 17.25s-6.5-4.1-6.5-9.05A3.7 3.7 0 0 1 7.2 4.5c1.25 0 2.25.63 2.8 1.56A3.4 3.4 0 0 1 12.8 4.5a3.7 3.7 0 0 1 3.7 3.7c0 4.95-6.5 9.05-6.5 9.05Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span>
            {favoriteCount} {favoriteCount === 1 ? "favorite" : "favorites"}
          </span>
        </button>

        {showDownloadCta && (
          <Button
            variant="primary"
            size="sm"
            className="share-mobile-dl-btn"
            onClick={() =>
              handleOpenDownloadDialog(
                selectMode && selectedList.length > 0 ? "selected" : "all",
              )
            }
            disabled={album.photoCount === 0}
          >
            <span>Download</span>
            <svg viewBox="0 0 16 16" fill="none" className="share-topbar-arrow" aria-hidden="true">
              <path
                d="M8 2.75v7.5m0 0L5 7.25M8 10.25l3-3M3.25 12.75h9.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Button>
        )}
      </div>

      {lightboxIndex !== null && (
        <ShareLightbox
          slug={slug}
          photos={visiblePhotos}
          activeIndex={lightboxIndex}
          favoriteIds={favoriteIds}
          stripMetadata={policy.stripMetadata}
          allowDownload={showDownloadCta}
          preferredQuality={preferredQuality}
          onClose={() => setLightboxIndex(null)}
          onNavigate={(nextIndex) => setLightboxIndex(nextIndex)}
          onToggleFavorite={(photoId) => void handleToggleFavorite(photoId)}
        />
      )}

      {showDownloadCta && downloadOpen && (
        <ShareDownloadDialog
          key={`${downloadScope}:${selectedList.length}`}
          open={downloadOpen}
          onClose={() => setDownloadOpen(false)}
          slug={slug}
          mode={policy.mode}
          allowedQualities={policy.allowedQualities}
          totalCount={album.photoCount}
          totalBytes={album.totalBytes}
          favoriteIds={favoriteList}
          selectedPhotoIds={selectedList}
          initialScope={downloadScope}
          photoBytesById={photoBytesById}
        />
      )}
    </section>
  );
}
