import "server-only";

import { createHash } from "node:crypto";

import type { DownloadQuality } from "@/contracts/share";

import type { AnalyticsEventRepository } from "./repository";

export interface AnalyticsDeps {
  repository: AnalyticsEventRepository;
  now?: () => Date;
}

export interface DownloadEventOptions {
  photoId: string | null;
  quality: DownloadQuality;
}

export interface AnalyticsService {
  /** Best effort: a failed insert never breaks the gallery. */
  recordGalleryView(shareId: string, requestHeaders: Headers): Promise<void>;
  /** Best effort: returns true when stored, false when the insert fails. */
  recordPhotoView(shareId: string, photoId: string, requestHeaders: Headers): Promise<boolean>;
  /** Best effort: a failed insert never breaks a download. */
  recordDownload(
    shareId: string,
    options: DownloadEventOptions,
    requestHeaders: Headers,
  ): Promise<void>;
}

const FALLBACK_ADDRESS = "unknown";

/** First proxy hop, then the direct address, then a fixed fallback. */
export function clientAddress(requestHeaders: Headers): string {
  const forwarded = requestHeaders.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  if (firstHop) {
    return firstHop;
  }

  const realAddress = requestHeaders.get("x-real-ip")?.trim();
  return realAddress || FALLBACK_ADDRESS;
}

/** UTC day key, so one visitor is indistinguishable within a day and across shares. */
export function visitorDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function hashVisitor(address: string, dayKey: string): string {
  return createHash("sha256").update(`${address}:${dayKey}`).digest("hex");
}

export function createAnalyticsService(deps: AnalyticsDeps): AnalyticsService {
  function visitorContext(requestHeaders: Headers): { visitorHash: string; at: Date } {
    const at = deps.now?.() ?? new Date();
    return {
      visitorHash: hashVisitor(clientAddress(requestHeaders), visitorDayKey(at)),
      at,
    };
  }

  return {
    async recordGalleryView(shareId, requestHeaders) {
      const { visitorHash, at } = visitorContext(requestHeaders);

      try {
        await deps.repository.recordView({
          shareId,
          photoId: null,
          visitorHash,
          at,
        });
      } catch (error) {
        console.error("[analytics] recording a gallery view failed:", error);
      }
    },

    async recordPhotoView(shareId, photoId, requestHeaders) {
      const { visitorHash, at } = visitorContext(requestHeaders);

      try {
        await deps.repository.recordView({
          shareId,
          photoId,
          visitorHash,
          at,
        });
        return true;
      } catch (error) {
        console.error("[analytics] recording a photo view failed:", error);
        return false;
      }
    },

    async recordDownload(shareId, options, requestHeaders) {
      const { visitorHash, at } = visitorContext(requestHeaders);

      try {
        await deps.repository.recordDownload({
          shareId,
          photoId: options.photoId,
          quality: options.quality,
          visitorHash,
          at,
        });
      } catch (error) {
        console.error("[analytics] recording a download failed:", error);
      }
    },
  };
}
