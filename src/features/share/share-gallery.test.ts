import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PHOTO_FILTERS, PHOTO_SORTS, type Photo } from "@/contracts/album";
import type { GalleryAlbum, SharePolicy } from "@/contracts/share";
import {
  FILTER_LABELS,
  SORT_LABELS,
  ShareGallery,
  buildShareThumbSrcSet,
  buildShareThumbUrl,
  formatExpiry,
  formatShareBytes,
  isShareThumbUnavailable,
  resolvePreferredQuality,
  resolveShareThumbMode,
} from "./share-gallery";
import { ShareLightbox } from "./share-lightbox";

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
