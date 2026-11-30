import type { AlbumFolderInput, DriveFolderOption, DriveFolderSource } from "@/contracts/admin";

import { extractDriveFolderId } from "./drive-folder";

export interface InitialAlbumFolder {
  driveFolderId: string;
  name?: string;
}

export interface SelectedFolderRow {
  driveFolderId: string;
  displayName: string;
  source: DriveFolderSource;
  sourceLabel: string;
  ownerName: string | null;
  recursive: boolean;
}

export const DRIVE_FOLDER_SOURCE_LABEL: Record<DriveFolderSource, string> = {
  shared: "shared with me",
  shared_drive: "Shared Drive",
  pasted: "pasted",
};

export function createInitialSelectedFolders(
  initialFolder: InitialAlbumFolder | null | undefined,
  discoveredFolders: readonly DriveFolderOption[],
): AlbumFolderInput[] {
  if (!initialFolder) {
    return [];
  }

  const folderId = extractDriveFolderId(initialFolder.driveFolderId);
  if (!folderId) {
    return [];
  }

  const known = discoveredFolders.find((folder) => folder.id === folderId);
  const name = initialFolder.name?.trim() || known?.name;

  return [
    {
      driveFolderId: folderId,
      ...(name ? { name } : {}),
      recursive: true,
    },
  ];
}

export function addPastedAlbumFolder(
  selected: readonly AlbumFolderInput[],
  rawInput: string,
  discoveredFolders: readonly DriveFolderOption[],
):
  | { ok: true; nextSelected: AlbumFolderInput[]; addedId: string }
  | { ok: false; error: string } {
  const folderId = extractDriveFolderId(rawInput);
  if (!folderId) {
    return { ok: false, error: "Paste a Drive folder URL or id first." };
  }

  if (selected.some((item) => item.driveFolderId === folderId)) {
    return { ok: false, error: "That folder is already part of this album." };
  }

  const known = discoveredFolders.find((folder) => folder.id === folderId);

  return {
    ok: true,
    addedId: folderId,
    nextSelected: [
      ...selected,
      {
        driveFolderId: folderId,
        ...(known?.name ? { name: known.name } : {}),
        recursive: true,
      },
    ],
  };
}

export function toggleDiscoveredAlbumFolder(
  selected: readonly AlbumFolderInput[],
  folder: DriveFolderOption,
): AlbumFolderInput[] {
  if (selected.some((item) => item.driveFolderId === folder.id)) {
    return selected.filter((item) => item.driveFolderId !== folder.id);
  }
  return [...selected, { driveFolderId: folder.id, name: folder.name, recursive: true }];
}

export function setAlbumFolderRecursive(
  selected: readonly AlbumFolderInput[],
  driveFolderId: string,
  recursive: boolean,
): AlbumFolderInput[] {
  return selected.map((item) =>
    item.driveFolderId === driveFolderId ? { ...item, recursive } : item,
  );
}

export function removeAlbumFolder(
  selected: readonly AlbumFolderInput[],
  driveFolderId: string,
): AlbumFolderInput[] {
  return selected.filter((item) => item.driveFolderId !== driveFolderId);
}

/**
 * Projects every selected folder — whether picked from discovered folders, pasted by URL/ID,
 * or prefilled via `initialFolder` from `/admin/drive` — into a visible row with recursion
 * and removal metadata.
 */
export function buildSelectedFolderRows(
  selected: readonly AlbumFolderInput[],
  discoveredFolders: readonly DriveFolderOption[],
): SelectedFolderRow[] {
  const knownById = new Map(discoveredFolders.map((folder) => [folder.id, folder]));

  return selected.map((item) => {
    const known = knownById.get(item.driveFolderId);
    const source: DriveFolderSource = known?.source ?? "pasted";
    const displayName = item.name?.trim() || known?.name || item.driveFolderId;

    return {
      driveFolderId: item.driveFolderId,
      displayName,
      source,
      sourceLabel: DRIVE_FOLDER_SOURCE_LABEL[source],
      ownerName: known?.ownerName ?? null,
      recursive: item.recursive ?? true,
    };
  });
}
