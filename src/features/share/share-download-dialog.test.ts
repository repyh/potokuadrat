import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  LARGE_ARCHIVE_BYTES,
  MAX_ZIP_BYTES,
  MAX_ZIP_PHOTOS,
  ShareDownloadDialog,
  estimateSelectionBytes,
  estimateWebBytes,
  evaluateArchiveLimit,
} from "./share-download-dialog";

describe("download size estimation", () => {
  it("estimates smaller Web 2048px byte sizes monotonically", () => {
    expect(estimateWebBytes(0)).toBe(0);
    expect(estimateWebBytes(-10)).toBe(0);
    expect(estimateWebBytes(1000)).toBe(200);
    expect(estimateWebBytes(240 * 1024 * 1024)).toBe(48 * 1024 * 1024);
  });

  it("uses exact album totalBytes for scope=all", () => {
    const estimate = estimateSelectionBytes({
      scope: "all",
      totalCount: 24,
      totalBytes: 240 * 1024 * 1024,
      favoriteIds: ["p1", "p2"],
    });

    expect(estimate.originalBytes).toBe(240 * 1024 * 1024);
    expect(estimate.webBytes).toBe(48 * 1024 * 1024);
    expect(estimate.isOriginalApproximate).toBe(false);
  });

  it("sums exact known byte sizes for favorites and falls back to album average for unloaded ones", () => {
    const exact = estimateSelectionBytes({
      scope: "favorites",
      totalCount: 10,
      totalBytes: 100 * 1024 * 1024,
      favoriteIds: ["p1", "p2"],
      photoBytesById: {
        p1: 8 * 1024 * 1024,
        p2: 12 * 1024 * 1024,
      },
    });
    expect(exact.originalBytes).toBe(20 * 1024 * 1024);
    expect(exact.isOriginalApproximate).toBe(false);

    const partial = estimateSelectionBytes({
      scope: "favorites",
      totalCount: 10,
      totalBytes: 100 * 1024 * 1024,
      favoriteIds: ["p1", "p-unloaded"],
      photoBytesById: {
        p1: 8 * 1024 * 1024,
      },
    });
    expect(partial.originalBytes).toBe(18 * 1024 * 1024);
    expect(partial.isOriginalApproximate).toBe(true);
  });
});

describe("archive 413 guard (500 photos / 2 GB)", () => {
  it("permits selections right at the 500-photo and 2 GB boundaries", () => {
    const atLimit = evaluateArchiveLimit({
      selectedCount: MAX_ZIP_PHOTOS,
      originalBytes: MAX_ZIP_BYTES,
      estimatedBytes: MAX_ZIP_BYTES,
    });
    expect(atLimit.exceedsPhotoLimit).toBe(false);
    expect(atLimit.exceedsByteLimit).toBe(false);
    expect(atLimit.blocked).toBe(false);
    expect(atLimit.isLarge).toBe(true);
  });

  it("blocks selections exceeding 500 photos", () => {
    const status = evaluateArchiveLimit({
      selectedCount: MAX_ZIP_PHOTOS + 1,
      originalBytes: 100 * 1024 * 1024,
      estimatedBytes: 20 * 1024 * 1024,
    });
    expect(status.exceedsPhotoLimit).toBe(true);
    expect(status.exceedsByteLimit).toBe(false);
    expect(status.blocked).toBe(true);
    expect(status.isLarge).toBe(false);
  });

  it("blocks selections exceeding 2 GB original size even for smaller web estimates", () => {
    const status = evaluateArchiveLimit({
      selectedCount: 200,
      originalBytes: MAX_ZIP_BYTES + 1,
      estimatedBytes: 400 * 1024 * 1024,
    });
    expect(status.exceedsPhotoLimit).toBe(false);
    expect(status.exceedsByteLimit).toBe(true);
    expect(status.blocked).toBe(true);
  });

  it("marks large archives within caps for streaming advisory", () => {
    const largeByBytes = evaluateArchiveLimit({
      selectedCount: 40,
      originalBytes: LARGE_ARCHIVE_BYTES,
      estimatedBytes: LARGE_ARCHIVE_BYTES,
    });
    expect(largeByBytes.blocked).toBe(false);
    expect(largeByBytes.isLarge).toBe(true);
  });
});

describe("ShareDownloadDialog markup", () => {
  it("renders quality size estimates and an active ZIP download link when within limits", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareDownloadDialog, {
        open: true,
        onClose: () => {},
        slug: "seed-public",
        mode: "public",
        allowedQualities: ["original", "web"],
        totalCount: 24,
        totalBytes: 240 * 1024 * 1024,
        favoriteIds: ["p1", "p2", "p3"],
      }),
    );

    expect(markup).toContain("Original — full resolution");
    expect(markup).toContain("240 MB");
    expect(markup).toContain("Web 2048px — smaller");
    expect(markup).toContain("~48.0 MB");
    expect(markup).toContain("All photos (24)");
    expect(markup).toContain("Favorites (3)");
    expect(markup).toContain('href="/api/share/seed-public/download.zip?quality=original&amp;scope=all"');
    expect(markup).toContain("Download ZIP (24)");
    expect(markup).not.toContain("Selection exceeds single-ZIP limit");
  });

  it("blocks ZIP download inline when photo count exceeds 500", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareDownloadDialog, {
        open: true,
        onClose: () => {},
        slug: "large-wedding",
        mode: "public",
        allowedQualities: ["original", "web"],
        totalCount: 520,
        totalBytes: 800 * 1024 * 1024,
        favoriteIds: ["p1", "p2"],
      }),
    );

    expect(markup).toContain("Selection exceeds single-ZIP limit");
    expect(markup).toContain("520 photos");
    expect(markup).toContain("500 photos");
    expect(markup).toContain("Download photos individually");
    expect(markup).not.toContain("/api/share/large-wedding/download.zip");
    expect(markup).toContain("disabled");
  });

  it("blocks ZIP download inline when totalBytes exceeds 2 GB", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareDownloadDialog, {
        open: true,
        onClose: () => {},
        slug: "hi-res-shoot",
        mode: "public",
        allowedQualities: ["original", "web"],
        totalCount: 180,
        totalBytes: Math.round(2.5 * 1024 ** 3),
        favoriteIds: [],
      }),
    );

    expect(markup).toContain("Selection exceeds single-ZIP limit");
    expect(markup).toContain("2.50 GB");
    expect(markup).toContain("2 GB single-ZIP limit");
    expect(markup).toContain("Download photos individually");
    expect(markup).not.toContain("/api/share/hi-res-shoot/download.zip");
    expect(markup).toContain("disabled");
  });

  it("supports selected-photo scope with explicit ids and enforces 500-photo / 2 GB limits", () => {
    const selectedOk = renderToStaticMarkup(
      createElement(ShareDownloadDialog, {
        open: true,
        onClose: () => {},
        slug: "seed-public",
        mode: "magic_link",
        allowedQualities: ["original", "web"],
        totalCount: 24,
        totalBytes: 240 * 1024 * 1024,
        favoriteIds: ["p1"],
        selectedPhotoIds: ["p2", "p3"],
        initialScope: "selected",
        photoBytesById: {
          p2: 5 * 1024 * 1024,
          p3: 7 * 1024 * 1024,
        },
      }),
    );

    expect(selectedOk).toContain("Selected (2)");
    expect(selectedOk).toContain("12.0 MB");
    expect(selectedOk).toContain(
      'href="/api/share/seed-public/download.zip?quality=original&amp;scope=all&amp;ids=p2%2Cp3"',
    );
    expect(selectedOk).toContain("Download ZIP (2)");

    const over500 = Array.from({ length: MAX_ZIP_PHOTOS + 1 }, (_, i) => `p-${i}`);
    const selectedBlocked = renderToStaticMarkup(
      createElement(ShareDownloadDialog, {
        open: true,
        onClose: () => {},
        slug: "seed-public",
        mode: "public",
        allowedQualities: ["original", "web"],
        totalCount: 600,
        totalBytes: 600 * 1024 * 1024,
        favoriteIds: [],
        selectedPhotoIds: over500,
        initialScope: "selected",
      }),
    );

    expect(selectedBlocked).toContain("Selection exceeds single-ZIP limit");
    expect(selectedBlocked).toContain("501 photos");
    expect(selectedBlocked).not.toContain("/api/share/seed-public/download.zip");
  });
});
