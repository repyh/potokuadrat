import { describe, expect, it } from "vitest";

import type { DriveFolderOption } from "@/contracts/admin";

import { extractDriveFolderId } from "./drive-folder";
import {
  addPastedAlbumFolder,
  buildSelectedFolderRows,
  createInitialSelectedFolders,
  removeAlbumFolder,
  setAlbumFolderRecursive,
  toggleDiscoveredAlbumFolder,
} from "./new-album-folders";

const DISCOVERED: DriveFolderOption[] = [
  {
    id: "1AbCdEfGhIjKlMnOpQrStUv",
    name: "Wedding Ceremony",
    source: "shared",
    ownerName: "Ayu",
  },
  {
    id: "2ZyXwVuTsRqPoNmLkJiHgFe",
    name: "Studio Shared Drive",
    source: "shared_drive",
    ownerName: null,
  },
];

describe("extractDriveFolderId", () => {
  it("extracts folder ids from standard URLs, query id URLs, and bare ids", () => {
    expect(
      extractDriveFolderId(
        "https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQrStUv?usp=sharing",
      ),
    ).toBe("1AbCdEfGhIjKlMnOpQrStUv");
    expect(
      extractDriveFolderId("https://drive.google.com/open?id=9XkLmNoPqRsTuVwXyZ"),
    ).toBe("9XkLmNoPqRsTuVwXyZ");
    expect(extractDriveFolderId("  bareFolderId_12345  ")).toBe("bareFolderId_12345");
    expect(extractDriveFolderId("   ")).toBe("");
  });
});

describe("new-album-folders helpers (O6)", () => {
  it("renders initialFolder from /admin/drive as a visible row even when not in discovered folders", () => {
    const selected = createInitialSelectedFolders(
      { driveFolderId: "9ExternalDriveFolderId", name: "Bali Elopement" },
      [],
    );

    const rows = buildSelectedFolderRows(selected, []);
    expect(rows).toEqual([
      {
        driveFolderId: "9ExternalDriveFolderId",
        displayName: "Bali Elopement",
        source: "pasted",
        sourceLabel: "pasted",
        ownerName: null,
        recursive: true,
      },
    ]);
  });

  it("enriches initialFolder metadata when it matches a discovered folder", () => {
    const selected = createInitialSelectedFolders(
      { driveFolderId: "1AbCdEfGhIjKlMnOpQrStUv" },
      DISCOVERED,
    );

    const rows = buildSelectedFolderRows(selected, DISCOVERED);
    expect(rows).toEqual([
      {
        driveFolderId: "1AbCdEfGhIjKlMnOpQrStUv",
        displayName: "Wedding Ceremony",
        source: "shared",
        sourceLabel: "shared with me",
        ownerName: "Ayu",
        recursive: true,
      },
    ]);
  });

  it("adds pasted Drive folder URLs and makes them visible in selected rows with recursion and removal", () => {
    const added = addPastedAlbumFolder(
      [],
      "https://drive.google.com/drive/folders/3PastedFolderId999?usp=drive_link",
      DISCOVERED,
    );
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }

    expect(added.addedId).toBe("3PastedFolderId999");
    expect(buildSelectedFolderRows(added.nextSelected, DISCOVERED)).toEqual([
      {
        driveFolderId: "3PastedFolderId999",
        displayName: "3PastedFolderId999",
        source: "pasted",
        sourceLabel: "pasted",
        ownerName: null,
        recursive: true,
      },
    ]);

    const toggledOff = setAlbumFolderRecursive(
      added.nextSelected,
      "3PastedFolderId999",
      false,
    );
    expect(buildSelectedFolderRows(toggledOff, DISCOVERED)[0]?.recursive).toBe(false);

    const duplicate = addPastedAlbumFolder(toggledOff, "3PastedFolderId999", DISCOVERED);
    expect(duplicate.ok).toBe(false);

    const removed = removeAlbumFolder(toggledOff, "3PastedFolderId999");
    expect(buildSelectedFolderRows(removed, DISCOVERED)).toEqual([]);
  });

  it("toggles discovered folders cleanly", () => {
    const afterAdd = toggleDiscoveredAlbumFolder([], DISCOVERED[1]);
    expect(buildSelectedFolderRows(afterAdd, DISCOVERED)).toMatchObject([
      {
        driveFolderId: "2ZyXwVuTsRqPoNmLkJiHgFe",
        displayName: "Studio Shared Drive",
        sourceLabel: "Shared Drive",
        recursive: true,
      },
    ]);

    const afterRemove = toggleDiscoveredAlbumFolder(afterAdd, DISCOVERED[1]);
    expect(afterRemove).toEqual([]);
  });
});
