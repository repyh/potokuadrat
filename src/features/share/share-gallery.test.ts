import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PHOTO_FILTERS, PHOTO_SORTS, type Photo } from "@/contracts/album";
import type { GalleryAlbum, SharePolicy } from "@/contracts/share";
import {
  FILTER_LABELS,
  SORT_LABELS,
  ShareGallery,
  buildSelectedArchiveUrl,
  buildShareThumbSrcSet,
  buildShareThumbUrl,
  distributeMasonryColumns,
  formatExpiry,
  formatPhotoAspectRatio,
  formatShareBytes,
  getUnfavoritedSelectedIds,
  isShareThumbUnavailable,
  resolveMasonryColumnCount,
  resolvePhotoAspectRatio,
  resolvePreferredQuality,
  resolveShareThumbMode,
  selectAllVisibleIds,
  toggleSelectedId,
} from "./share-gallery";
import {
  ShareLightbox,
  buildPhotoViewUrl,
  recordSharePhotoView,
  shouldRecordPhotoView,
} from "./share-lightbox";

describe("FILTER_LABELS", () => {
  it("has a label for every PhotoFilter key", () => {
    for (const f of PHOTO_FILTERS) {
      expect(FILTER_LABELS[f]).toBeDefined();
      expect(typeof FILTER_LABELS[f]).toBe("string");
    }
  });

  it("covers exactly the four known filters", () => {
    expect(Object.keys(FILTER_LABELS)).toHaveLength(4);
  });
});

describe("SORT_LABELS", () => {
  it("has a label for every PhotoSort key", () => {
    for (const s of PHOTO_SORTS) {
      expect(SORT_LABELS[s]).toBeDefined();
      expect(typeof SORT_LABELS[s]).toBe("string");
    }
    expect(Object.keys(SORT_LABELS)).toHaveLength(3);
  });
});

describe("formatExpiry", () => {
  it("returns null when expiresAt is null", () => {
    expect(formatExpiry(null)).toBeNull();
  });

  it("returns null for an invalid date string", () => {
    expect(formatExpiry("not-a-date")).toBeNull();
  });

  it("formats a valid ISO 8601 date as 'Mon DD, YYYY'", () => {
    // 2026-01-15 UTC → "Jan 15, 2026"
    const result = formatExpiry("2026-01-15T00:00:00.000Z");
    expect(result).toMatch(/Jan(uary)?\s+15,?\s+2026/);
  });

  it("returns a non-empty string for a valid date", () => {
    const result = formatExpiry("2027-06-30T12:00:00.000Z");
    expect(result).not.toBeNull();
    expect(result!.length).toBeGreaterThan(0);
  });
});

describe("resolvePreferredQuality", () => {
  it("returns 'original' when it is in the allowed list", () => {
    expect(resolvePreferredQuality(["original", "web"])).toBe("original");
    expect(resolvePreferredQuality(["web", "original"])).toBe("original");
  });

  it("returns the first quality when 'original' is not allowed", () => {
    expect(resolvePreferredQuality(["web"])).toBe("web");
  });

  it("returns 'web' as the fallback when the list is empty", () => {
    expect(resolvePreferredQuality([])).toBe("web");
  });
});

describe("thumbnail URL metadata mode isolation", () => {
  it("maps stripMetadata to clean vs raw mode", () => {
    expect(resolveShareThumbMode(true)).toBe("clean");
    expect(resolveShareThumbMode(false)).toBe("raw");
  });

  it("builds encoded single thumbnail URLs with m=clean or m=raw", () => {
    expect(buildShareThumbUrl("album/one", "photo 2", 400, true)).toBe(
      "/s/album%2Fone/thumb/photo%202?w=400&m=clean",
    );
    expect(buildShareThumbUrl("album/one", "photo 2", 1600, false)).toBe(
      "/s/album%2Fone/thumb/photo%202?w=1600&m=raw",
    );
  });

  it("builds encoded responsive thumbnail srcSet widths with m=clean or m=raw", () => {
    expect(buildShareThumbSrcSet("album/one", "photo 2", true)).toBe(
      "/s/album%2Fone/thumb/photo%202?w=400&m=clean 400w, /s/album%2Fone/thumb/photo%202?w=800&m=clean 800w",
    );
    expect(buildShareThumbSrcSet("slug", "id", false, [800, 1600])).toBe(
      "/s/slug/thumb/id?w=800&m=raw 800w, /s/slug/thumb/id?w=1600&m=raw 1600w",
    );
  });

  it("threads policy.stripMetadata into ShareGallery and ShareLightbox thumbnail URLs", () => {
    const photo: Photo = {
      id: "photo-1",
      name: "Ceremony.jpg",
      width: 1600,
      height: 1200,
      bytes: 1024,
      takenAt: null,
      orientation: "landscape",
      thumbStatus: "ready",
      sortIndex: 0,
    };
    const album: GalleryAlbum = {
      slug: "album-1",
      title: "Wedding",
      photoCount: 1,
      totalBytes: 1024,
      orientationCounts: { landscape: 1, portrait: 0 },
      footerEnabled: true,
      branding: null,
      photographerName: "Studio",
    };
    const basePolicy: SharePolicy = {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["original", "web"],
      stripMetadata: true,
      expiresAt: null,
    };

    const cleanGallery = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "wedding",
        album,
        policy: { ...basePolicy, stripMetadata: true },
        initialPage: { photos: [photo], nextCursor: null, total: 1 },
      }),
    );
    expect(cleanGallery).toContain("/s/wedding/thumb/photo-1?w=400&amp;m=clean");
    expect(cleanGallery).toContain("/s/wedding/thumb/photo-1?w=800&amp;m=clean 800w");
    expect(cleanGallery).not.toContain("m=raw");

    const rawGallery = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "wedding",
        album,
        policy: { ...basePolicy, stripMetadata: false },
        initialPage: { photos: [photo], nextCursor: null, total: 1 },
      }),
    );
    expect(rawGallery).toContain("/s/wedding/thumb/photo-1?w=400&amp;m=raw");
    expect(rawGallery).toContain("/s/wedding/thumb/photo-1?w=800&amp;m=raw 800w");
    expect(rawGallery).not.toContain("m=clean");

    const cleanLightbox = renderToStaticMarkup(
      createElement(ShareLightbox, {
        slug: "wedding",
        photos: [photo],
        activeIndex: 0,
        favoriteIds: new Set<string>(),
        stripMetadata: true,
        allowDownload: true,
        preferredQuality: "original",
        onClose: () => {},
        onNavigate: () => {},
        onToggleFavorite: () => {},
      }),
    );
    expect(cleanLightbox).toContain("/s/wedding/thumb/photo-1?w=1600&amp;m=clean");
    expect(cleanLightbox).toContain("/s/wedding/thumb/photo-1?w=800&amp;m=clean 800w");
    expect(cleanLightbox).not.toContain("m=raw");

    const rawLightbox = renderToStaticMarkup(
      createElement(ShareLightbox, {
        slug: "wedding",
        photos: [photo],
        activeIndex: 0,
        favoriteIds: new Set<string>(),
        stripMetadata: false,
        allowDownload: true,
        preferredQuality: "original",
        onClose: () => {},
        onNavigate: () => {},
        onToggleFavorite: () => {},
      }),
    );
    expect(rawLightbox).toContain("/s/wedding/thumb/photo-1?w=1600&amp;m=raw");
    expect(rawLightbox).toContain("/s/wedding/thumb/photo-1?w=800&amp;m=raw 800w");
    expect(rawLightbox).not.toContain("m=clean");
  });
});

describe("formatShareBytes", () => {
  it("formats zero and byte magnitudes cleanly", () => {
    expect(formatShareBytes(0)).toBe("0 B");
    expect(formatShareBytes(1024)).toBe("1.0 KB");
    expect(formatShareBytes(24 * 1024 * 1024)).toBe("24.0 MB");
    expect(formatShareBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.50 GB");
  });
});

describe("failed thumbnail fallback", () => {
  it("flags failed, missing, and runtime image error states as unavailable", () => {
    expect(isShareThumbUnavailable("ready", false)).toBe(false);
    expect(isShareThumbUnavailable("pending", false)).toBe(false);
    expect(isShareThumbUnavailable("ready", true)).toBe(true);
    expect(isShareThumbUnavailable("pending", true)).toBe(true);
    expect(isShareThumbUnavailable("failed", false)).toBe(true);
    expect(isShareThumbUnavailable("missing", false)).toBe(true);
  });

  it("renders a clean placeholder instead of an img when thumbStatus is failed or missing", () => {
    const readyPhoto: Photo = {
      id: "photo-ready",
      name: "Ceremony.jpg",
      width: 1600,
      height: 1200,
      bytes: 2048,
      takenAt: null,
      orientation: "landscape",
      thumbStatus: "ready",
      sortIndex: 0,
    };
    const failedPhoto: Photo = {
      ...readyPhoto,
      id: "photo-failed",
      name: "Corrupt_Frame.jpg",
      thumbStatus: "failed",
      sortIndex: 1,
    };
    const missingPhoto: Photo = {
      ...readyPhoto,
      id: "photo-missing",
      name: "Removed_From_Drive.jpg",
      thumbStatus: "missing",
      sortIndex: 2,
    };

    const album: GalleryAlbum = {
      slug: "album-1",
      title: "Wedding",
      photoCount: 3,
      totalBytes: 6144,
      orientationCounts: { landscape: 3, portrait: 0 },
      footerEnabled: true,
      branding: null,
      photographerName: "Studio",
    };
    const policy: SharePolicy = {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["original", "web"],
      stripMetadata: true,
      expiresAt: null,
    };

    const markup = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "wedding",
        album,
        policy,
        initialPage: { photos: [readyPhoto, failedPhoto, missingPhoto], nextCursor: null, total: 3 },
      }),
    );

    // Only the ready photo renders an <img>; failed and missing photos render human fallbacks.
    expect(markup).toContain("/s/wedding/thumb/photo-ready?w=400&amp;m=clean");
    expect(markup).not.toContain("/s/wedding/thumb/photo-failed");
    expect(markup).not.toContain("/s/wedding/thumb/photo-missing");
    expect(markup).toContain("Preview unavailable");
    expect(markup).toContain("Corrupt_Frame.jpg");
    expect(markup).toContain("File unavailable");
    expect(markup).toContain("Removed_From_Drive.jpg");
    expect(markup).toContain('aria-label="Open Corrupt_Frame.jpg"');
    expect(markup).toContain('aria-label="Open Removed_From_Drive.jpg"');
  });
});

describe("C2/C3 wireframe markup & zero-leak chrome", () => {
  it("renders single dark top navbar, SHARED GALLERY header, orientation summary, masonry columns, mobile bar, and zero links to /", () => {
    const photos: Photo[] = [
      {
        id: "p-land",
        name: "Ceremony_01.jpg",
        width: 1800,
        height: 1200,
        bytes: 2_000_000,
        takenAt: null,
        orientation: "landscape",
        thumbStatus: "ready",
        sortIndex: 0,
      },
      {
        id: "p-port",
        name: "Portrait_02.jpg",
        width: 1200,
        height: 1800,
        bytes: 1_500_000,
        takenAt: null,
        orientation: "portrait",
        thumbStatus: "ready",
        sortIndex: 1,
      },
    ];
    const album: GalleryAlbum = {
      slug: "autumn-wedding",
      title: "Autumn Wedding",
      photoCount: 2,
      totalBytes: 3_500_000,
      orientationCounts: { landscape: 1, portrait: 1 },
      footerEnabled: true,
      branding: { title: "Studio Aurora" },
      photographerName: "Elena Vance",
    };
    const policy: SharePolicy = {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["original", "web"],
      stripMetadata: true,
      expiresAt: null,
    };

    const markup = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "autumn-wedding",
        album,
        policy,
        initialPage: { photos, nextCursor: null, total: 2 },
        brandTitle: "Studio Aurora",
      }),
    );

    // Single dark top navbar (no left spine or white site-navbar)
    expect(markup).toContain("share-topbar");
    expect(markup).not.toContain("share-spine");
    expect(markup).not.toContain("site-navbar");
    expect(markup).toContain("Studio Aurora");
    expect(markup).toContain("Autumn Wedding");
    expect(markup).toContain("Elena Vance");
    expect(markup).toContain("Download all");
    expect(markup).not.toContain("Downloads");

    // Gallery header & toolbar
    expect(markup).toContain("SHARED GALLERY");
    expect(markup).toContain("1 landscape · 1 portrait");
    expect(markup).toContain("Select");
    expect(markup).toContain("Showing 2 of 2");

    // Uncropped masonry columns with natural aspect ratios & hover filename caption
    expect(markup).toContain("share-masonry");
    expect(markup).toContain("share-masonry-col");
    expect(markup).toContain("aspect-ratio:1800 / 1200");
    expect(markup).toContain("aspect-ratio:1200 / 1800");
    expect(markup).toContain("share-tile-caption");
    expect(markup).toContain("Ceremony_01.jpg");

    // C3 mobile pinned bottom bar
    expect(markup).toContain("share-c3-mobile-bar");
    expect(markup).toContain("0 favorites");

    // Zero-leak guarantee (#105)
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("/login");
  });

  it("hides download destinations and buttons when allowDownload is false", () => {
    const album: GalleryAlbum = {
      slug: "view-only",
      title: "View Only Folio",
      photoCount: 1,
      totalBytes: 1024,
      orientationCounts: { landscape: 1, portrait: 0 },
      footerEnabled: true,
      branding: null,
      photographerName: null,
    };
    const policy: SharePolicy = {
      mode: "public",
      allowDownload: false,
      allowedQualities: ["original"],
      stripMetadata: true,
      expiresAt: null,
    };

    const markup = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "view-only",
        album,
        policy,
        initialPage: { photos: [], nextCursor: null, total: 0 },
      }),
    );

    expect(markup).not.toContain("Download all");
    expect(markup).not.toContain("Downloads");
    expect(markup).not.toContain("share-mobile-dl-btn");
  });
});

describe("masonry layout helpers", () => {
  it("resolves responsive wireframe column counts (4 desktop, 3 <=920px, 2 <=640px)", () => {
    expect(resolveMasonryColumnCount(1280)).toBe(4);
    expect(resolveMasonryColumnCount(921)).toBe(4);
    expect(resolveMasonryColumnCount(920)).toBe(3);
    expect(resolveMasonryColumnCount(768)).toBe(3);
    expect(resolveMasonryColumnCount(641)).toBe(3);
    expect(resolveMasonryColumnCount(640)).toBe(2);
    expect(resolveMasonryColumnCount(390)).toBe(2);
  });

  it("derives aspect ratios from natural dimensions with sensible fallbacks", () => {
    expect(resolvePhotoAspectRatio({ width: 1800, height: 1200, orientation: "landscape" })).toBe(
      1.5,
    );
    expect(resolvePhotoAspectRatio({ width: 1200, height: 1800, orientation: "portrait" })).toBeCloseTo(
      2 / 3,
    );
    expect(resolvePhotoAspectRatio({ width: null, height: null, orientation: "portrait" })).toBeCloseTo(
      2 / 3,
    );
    expect(resolvePhotoAspectRatio({ width: null, height: null, orientation: "landscape" })).toBeCloseTo(
      4 / 3,
    );
    expect(formatPhotoAspectRatio({ width: 4000, height: 6000, orientation: "portrait" })).toBe(
      "4000 / 6000",
    );
    expect(formatPhotoAspectRatio({ width: null, height: null, orientation: "portrait" })).toBe(
      "2 / 3",
    );
  });

  it("packs portrait and landscape items into shortest columns while preserving original indices", () => {
    const items = [
      { id: "tall-1", ratio: 0.5 }, // height 2.0 -> col 0 (2.0)
      { id: "wide-1", ratio: 2.0 }, // height 0.5 -> col 1 (0.5)
      { id: "wide-2", ratio: 2.0 }, // height 0.5 -> col 1 (1.0)
      { id: "wide-3", ratio: 2.0 }, // height 0.5 -> col 1 (1.5)
      { id: "wide-4", ratio: 2.0 }, // height 0.5 -> col 1 (2.0)
      { id: "next-1", ratio: 1.0 }, // tie (2.0 vs 2.0) -> col 0
    ];

    const columns = distributeMasonryColumns(items, 2, (item) => item.ratio);

    expect(columns).toHaveLength(2);
    expect(columns[0]!.map((entry) => entry.item.id)).toEqual(["tall-1", "next-1"]);
    expect(columns[0]!.map((entry) => entry.index)).toEqual([0, 5]);
    expect(columns[1]!.map((entry) => entry.item.id)).toEqual([
      "wide-1",
      "wide-2",
      "wide-3",
      "wide-4",
    ]);
    expect(columns[1]!.map((entry) => entry.index)).toEqual([1, 2, 3, 4]);
  });
});

describe("batch selection helpers", () => {
  it("toggles, selects visible, filters unfavorited, and builds encoded archive URLs", () => {
    let selected = new Set<string>();
    selected = toggleSelectedId(selected, "p-1");
    selected = toggleSelectedId(selected, "p-2");
    expect(Array.from(selected)).toEqual(["p-1", "p-2"]);

    selected = toggleSelectedId(selected, "p-1");
    expect(Array.from(selected)).toEqual(["p-2"]);

    selected = selectAllVisibleIds(selected, [{ id: "p-2" }, { id: "p-3" }, { id: "p-4" }]);
    expect(Array.from(selected)).toEqual(["p-2", "p-3", "p-4"]);

    const unfavorited = getUnfavoritedSelectedIds(selected, new Set(["p-2", "p-4"]));
    expect(unfavorited).toEqual(["p-3"]);

    expect(buildSelectedArchiveUrl("wedding/2026", "web", ["id-1", "id-2"])).toBe(
      "/api/share/wedding%2F2026/download.zip?quality=web&scope=all&ids=id-1%2Cid-2",
    );
  });
});

describe("lightbox photo-view analytics beacon", () => {
  it("builds encoded photo view URLs and deduplicates repeated views within a session", () => {
    expect(buildPhotoViewUrl("album/one", "photo 9")).toBe(
      "/api/share/album%2Fone/photos/photo%209/view",
    );

    const seen = new Set<string>();
    expect(shouldRecordPhotoView(seen, "seed-public", "photo-1")).toBe(true);
    expect(shouldRecordPhotoView(seen, "seed-public", "photo-1")).toBe(false);
    expect(shouldRecordPhotoView(seen, "seed-public", "photo-2")).toBe(true);
    expect(shouldRecordPhotoView(seen, "seed-public", "photo-2")).toBe(false);
  });

  it("sends best-effort POST requests and never throws on HTTP or network failures", async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ recorded: true }), { status: 200 }),
    );
    await expect(recordSharePhotoView("seed-public", "photo-1", okFetch)).resolves.toBe(true);
    expect(okFetch).toHaveBeenCalledWith("/api/share/seed-public/photos/photo-1/view", {
      method: "POST",
      keepalive: true,
    });

    const errStatusFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
    await expect(recordSharePhotoView("seed-public", "missing", errStatusFetch)).resolves.toBe(
      false,
    );

    const networkFailFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(recordSharePhotoView("seed-public", "photo-1", networkFailFetch)).resolves.toBe(
      false,
    );
  });
});

describe("ShareGallery accessibility attributes", () => {
  it("renders a skip link targeting the main gallery landmark and roving filter tabs", () => {
    const album: GalleryAlbum = {
      slug: "demo-album",
      title: "Demo Album",
      photoCount: 1,
      totalBytes: 1024,
      orientationCounts: { landscape: 1, portrait: 0 },
      footerEnabled: true,
      branding: null,
      photographerName: "Studio",
    };
    const policy: SharePolicy = {
      mode: "public",
      allowDownload: true,
      allowedQualities: ["original", "web"],
      stripMetadata: true,
      expiresAt: null,
    };
    const photo: Photo = {
      id: "p1",
      name: "IMG_001.jpg",
      width: 1200,
      height: 800,
      bytes: 1024,
      orientation: "landscape",
      thumbStatus: "ready",
      takenAt: null,
      sortIndex: 0,
    };

    const markup = renderToStaticMarkup(
      createElement(ShareGallery, {
        slug: "demo-folio",
        album,
        policy,
        initialPage: { photos: [photo], nextCursor: null, total: 1 },
      }),
    );

    expect(markup).toContain('href="#share-gallery-main"');
    expect(markup).toContain('id="share-gallery-main"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('tabindex="-1"');
  });
});
