import { describe, expect, it } from "vitest";

import type { AlbumDetail } from "@/contracts/admin";

import {
  deriveAlbumRecoveryState,
  formatIndexProgressSummary,
  indexingStatusHeadline,
  isIndexingTerminalStatus,
} from "./album-detail-helpers";

function sampleDetail(overrides: Partial<AlbumDetail> = {}): AlbumDetail {
  return {
    album: {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "autumn-wedding-a1b2",
      title: "Autumn Wedding",
      status: "ready",
      coverPhotoId: null,
      photoCount: 24,
      readyPhotoCount: 24,
      shareCount: 2,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T01:00:00.000Z",
    },
    folders: [
      {
        id: "folder-row-1",
        driveFolderId: "1AbCdEfGhIjKlMnOp",
        name: "Ceremony",
        recursive: true,
      },
    ],
    progress: {
      total: 24,
      ready: 24,
      pending: 0,
      failed: 0,
      missing: 0,
    },
    ...overrides,
  };
}

describe("album-detail-helpers (O5 & O11)", () => {
  it("identifies terminal indexing statuses and headlines", () => {
    expect(isIndexingTerminalStatus("indexing")).toBe(false);
    expect(isIndexingTerminalStatus("ready")).toBe(true);
    expect(isIndexingTerminalStatus("failed")).toBe(true);

    expect(indexingStatusHeadline("indexing")).toBe("Indexing in progress");
    expect(indexingStatusHeadline("ready")).toBe("Indexing complete");
    expect(indexingStatusHeadline("failed")).toBe("Indexing failed");
  });

  it("formats ready, failed, missing (and pending when active) counts", () => {
    expect(
      formatIndexProgressSummary({
        total: 269,
        ready: 269,
        pending: 0,
        failed: 0,
        missing: 0,
      }),
    ).toBe("269 ready · 0 failed · 0 missing");

    expect(
      formatIndexProgressSummary({
        total: 50,
        ready: 30,
        pending: 15,
        failed: 3,
        missing: 2,
      }),
    ).toBe("30 ready · 15 pending · 3 failed · 2 missing");
  });

  it("derives O11 recovery banners for failed indexing and lost Drive access", () => {
    expect(deriveAlbumRecoveryState(sampleDetail())).toEqual({
      showIndexingFailed: false,
      showDriveAccessLost: false,
    });

    const failedDetail = sampleDetail();
    failedDetail.album.status = "failed";
    expect(deriveAlbumRecoveryState(failedDetail)).toEqual({
      showIndexingFailed: true,
      showDriveAccessLost: false,
    });

    const allMissing = sampleDetail({
      progress: { total: 12, ready: 0, pending: 0, failed: 0, missing: 12 },
    });
    expect(deriveAlbumRecoveryState(allMissing)).toEqual({
      showIndexingFailed: false,
      showDriveAccessLost: true,
    });

    const noFolders = sampleDetail({ folders: [] });
    expect(deriveAlbumRecoveryState(noFolders)).toEqual({
      showIndexingFailed: false,
      showDriveAccessLost: true,
    });

    expect(deriveAlbumRecoveryState(sampleDetail(), true)).toEqual({
      showIndexingFailed: false,
      showDriveAccessLost: true,
    });
  });
});
