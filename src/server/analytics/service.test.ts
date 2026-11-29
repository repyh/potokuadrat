import { describe, expect, it, vi } from "vitest";

import type { AnalyticsEventRepository } from "./repository";
import {
  clientAddress,
  createAnalyticsService,
  hashVisitor,
  visitorDayKey,
} from "./service";

const NOW = new Date("2026-11-23T08:30:00.000Z");

function repository(
  overrides: Partial<AnalyticsEventRepository> = {},
): AnalyticsEventRepository {
  return {
    recordView: vi.fn(async () => {}),
    recordDownload: vi.fn(async () => {}),
    ...overrides,
  };
}

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe("analytics helpers", () => {
  it("uses the first forwarded hop, then the direct address, then a fallback", () => {
    expect(clientAddress(headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe(
      "203.0.113.9",
    );
    expect(clientAddress(headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientAddress(headers({}))).toBe("unknown");
  });

  it("hashes the visitor with the UTC day and never keeps the address", () => {
    const hash = hashVisitor("203.0.113.9", visitorDayKey(NOW));

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("203.0.113.9");
    expect(hash).not.toContain("203");
    expect(visitorDayKey(NOW)).toBe("2026-11-23");
    expect(hashVisitor("203.0.113.9", "2026-11-24")).not.toBe(hash);
    expect(hashVisitor("203.0.113.9", visitorDayKey(NOW))).toBe(hash);
  });
});

describe("recordGalleryView", () => {
  it("stores a hashed view with null photoId for the share", async () => {
    const repo = repository();
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    await service.recordGalleryView(
      "share-1",
      headers({ "x-forwarded-for": "203.0.113.9" }),
    );

    expect(repo.recordView).toHaveBeenCalledWith({
      shareId: "share-1",
      photoId: null,
      visitorHash: hashVisitor("203.0.113.9", "2026-11-23"),
      at: NOW,
    });
  });

  it("never throws when the insert fails", async () => {
    const repo = repository({
      recordView: vi.fn(async () => {
        throw new Error("database is down");
      }),
    });
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    await expect(
      service.recordGalleryView("share-1", headers({})),
    ).resolves.toBeUndefined();
  });
});

describe("recordPhotoView", () => {
  it("stores a hashed per-photo view and returns true", async () => {
    const repo = repository();
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    const recorded = await service.recordPhotoView(
      "share-1",
      "photo-1",
      headers({ "x-real-ip": "198.51.100.4" }),
    );

    expect(recorded).toBe(true);
    expect(repo.recordView).toHaveBeenCalledWith({
      shareId: "share-1",
      photoId: "photo-1",
      visitorHash: hashVisitor("198.51.100.4", "2026-11-23"),
      at: NOW,
    });
  });

  it("returns false and never throws when the insert fails", async () => {
    const repo = repository({
      recordView: vi.fn(async () => {
        throw new Error("database is down");
      }),
    });
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    await expect(
      service.recordPhotoView("share-1", "photo-1", headers({})),
    ).resolves.toBe(false);
  });
});

describe("recordDownload", () => {
  it("stores hashed single-photo and zip download events with quality", async () => {
    const repo = repository();
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    await service.recordDownload(
      "share-1",
      { photoId: "photo-1", quality: "web" },
      headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
    );
    await service.recordDownload(
      "share-1",
      { photoId: null, quality: "original" },
      headers({ "x-forwarded-for": "203.0.113.9" }),
    );

    expect(repo.recordDownload).toHaveBeenNthCalledWith(1, {
      shareId: "share-1",
      photoId: "photo-1",
      quality: "web",
      visitorHash: hashVisitor("203.0.113.9", "2026-11-23"),
      at: NOW,
    });
    expect(repo.recordDownload).toHaveBeenNthCalledWith(2, {
      shareId: "share-1",
      photoId: null,
      quality: "original",
      visitorHash: hashVisitor("203.0.113.9", "2026-11-23"),
      at: NOW,
    });
  });

  it("never throws when the download insert fails", async () => {
    const repo = repository({
      recordDownload: vi.fn(async () => {
        throw new Error("database is down");
      }),
    });
    const service = createAnalyticsService({ repository: repo, now: () => NOW });

    await expect(
      service.recordDownload("share-1", { photoId: null, quality: "original" }, headers({})),
    ).resolves.toBeUndefined();
  });
});
