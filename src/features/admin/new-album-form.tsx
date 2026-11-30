"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { AlbumFolderInput, DriveFolderOption } from "@/contracts/admin";
import { createAlbumAction } from "@/app/admin/albums/actions";
import {
  Alert,
  Button,
  Checkbox,
  Field,
  Fieldset,
  Input,
} from "@/components/ui";

import "./album-share-parity.css";
import {
  addPastedAlbumFolder,
  buildSelectedFolderRows,
  createInitialSelectedFolders,
  DRIVE_FOLDER_SOURCE_LABEL,
  removeAlbumFolder,
  setAlbumFolderRecursive,
  toggleDiscoveredAlbumFolder,
  type InitialAlbumFolder,
} from "./new-album-folders";

export interface NewAlbumFormProps {
  folders: DriveFolderOption[];
  foldersError: string | null;
  /** Nested folder levels the indexer walks; read-only, from server config. */
  maxDepth: number;
  initialFolder?: InitialAlbumFolder | null;
}

/**
 * Preview only. The server appends a short random suffix (`createAlbumSlug`), so the
 * final slug is shown after saving.
 */
function slugBase(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48)
      .replace(/-+$/g, "") || "album"
  );
}

export function NewAlbumForm({
  folders,
  foldersError,
  maxDepth,
  initialFolder = null,
}: NewAlbumFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<AlbumFolderInput[]>(() =>
    createInitialSelectedFolders(initialFolder, folders),
  );
  const [pasted, setPasted] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRows = buildSelectedFolderRows(selected, folders);
  const isSelected = (id: string) =>
    selected.some((folder) => folder.driveFolderId === id);

  const handleToggleFolder = (folder: DriveFolderOption) => {
    setError(null);
    setSelected((prev) => toggleDiscoveredAlbumFolder(prev, folder));
  };

  const handleSetRecursive = (id: string, value: boolean) => {
    setSelected((prev) => setAlbumFolderRecursive(prev, id, value));
  };

  const handleRemoveFolder = (id: string) => {
    setError(null);
    setSelected((prev) => removeAlbumFolder(prev, id));
  };

  const handleAddPastedFolder = () => {
    const result = addPastedAlbumFolder(selected, pasted, folders);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setSelected(result.nextSelected);
    setPasted("");
    setError(null);
  };

  const handlePastedKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (pasted.trim()) {
        handleAddPastedFolder();
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    if (title.trim().length < 2) {
      setError("Enter an album title.");
      return;
    }
    if (selected.length === 0) {
      setError("Pick at least one Drive folder to index.");
      return;
    }

    setSubmitting(true);
    setError(null);
    const result = await createAlbumAction({ title: title.trim(), folders: selected });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    router.push(`/admin/albums/${encodeURIComponent(result.data.id)}`);
    router.refresh();
  };

  return (
    <section className="admin-page" aria-labelledby="new-album-heading">
      <header className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Albums</p>
          <h1 id="new-album-heading">New album</h1>
          <p className="auth-lede">
            Album details, then the Drive folders to index.
          </p>
        </div>

        <div className="specimen-inline-cluster">
          <Link href="/admin/albums" className="ui-btn ui-btn-ghost ui-btn-md">
            <span className="ui-btn-label">Cancel</span>
          </Link>
          <Button type="submit" form="new-album-form" variant="primary" loading={submitting}>
            Save album →
          </Button>
        </div>
      </header>

      {error && (
        <Alert tone="danger" title="Could not create album" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <form id="new-album-form" onSubmit={handleSubmit} className="album-new-columns" noValidate>
        <div className="album-new-column">
          <Fieldset
            legend="1 · Album details"
            description="The title is shown to clients; the slug follows it."
          >
            <Field htmlFor="new-album-title" label="Title">
              <Input
                id="new-album-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                disabled={submitting}
                placeholder="Autumn Wedding — Kusuma"
                required
              />
            </Field>

            <Field
              htmlFor="new-album-slug"
              label="Slug"
              hint="A short suffix is added when the album is saved."
            >
              <Input id="new-album-slug" value={slugBase(title)} disabled readOnly />
            </Field>

            <div className="admin-cover-placeholder">
              <span className="admin-cover-mark" aria-hidden="true">
                {(title.trim().charAt(0) || "A").toUpperCase()}
              </span>
              <span>Pick a cover from the album photos after indexing.</span>
            </div>

            <p className="admin-empty-copy">
              Status becomes indexing once saved; originals are never downloaded.
            </p>
          </Fieldset>
        </div>

        <div className="album-new-column">
          <Fieldset
            legend="2 · Drive folders"
            description="Folders shared with the service account. Originals never leave Drive."
          >
            {foldersError && (
              <Alert tone="neutral" title="Folder discovery unavailable">
                {foldersError} Paste a folder URL instead.
              </Alert>
            )}

            {selectedRows.length > 0 && (
              <div className="album-folder-section" aria-label="Selected Drive folders">
                <div className="album-folder-section-head">
                  <span className="album-folder-section-label">
                    Selected folders ({selectedRows.length})
                  </span>
                </div>
                <div className="admin-folder-list">
                  {selectedRows.map((row) => (
                    <div
                      key={row.driveFolderId}
                      className="admin-folder-row album-folder-row-selected"
                    >
                      <div className="admin-table-primary">
                        <strong>{row.displayName}</strong>
                        <div className="album-folder-meta-line">
                          <span className="album-folder-source-tag">{row.sourceLabel}</span>
                          {row.ownerName && (
                            <span className="admin-table-sub">{row.ownerName}</span>
                          )}
                          {row.displayName !== row.driveFolderId && (
                            <code className="admin-table-sub">{row.driveFolderId}</code>
                          )}
                        </div>
                      </div>

                      <Checkbox
                        id={`recursive-${row.driveFolderId}`}
                        checked={row.recursive}
                        onChange={(event) =>
                          handleSetRecursive(row.driveFolderId, event.target.checked)
                        }
                        disabled={submitting}
                        label="Include subfolders"
                      />

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={submitting}
                        onClick={() => handleRemoveFolder(row.driveFolderId)}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {folders.length > 0 && (
              <div className="album-folder-section" aria-label="Discovered Drive folders">
                <span className="album-folder-section-label">
                  Folders shared with the service account
                </span>
                <div className="admin-folder-list">
                  {folders.map((folder) => {
                    const checked = isSelected(folder.id);

                    return (
                      <div key={folder.id} className="admin-folder-row">
                        <div className="admin-table-primary">
                          <Checkbox
                            id={`folder-${folder.id}`}
                            checked={checked}
                            onChange={() => handleToggleFolder(folder)}
                            disabled={submitting}
                            label={`${folder.name} · ${DRIVE_FOLDER_SOURCE_LABEL[folder.source]}${
                              folder.ownerName ? ` · ${folder.ownerName}` : ""
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <Field
              htmlFor="new-album-pasted-folder"
              label="Paste a Drive folder URL"
              hint={`Paste is the fallback when a folder is missing from the list. Depth ${maxDepth}, read-only.`}
            >
              <div className="admin-input-row">
                <Input
                  id="new-album-pasted-folder"
                  value={pasted}
                  onChange={(event) => setPasted(event.target.value)}
                  onKeyDown={handlePastedKeyDown}
                  disabled={submitting}
                  placeholder="https://drive.google.com/drive/folders/…"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={submitting || !pasted.trim()}
                  onClick={handleAddPastedFolder}
                >
                  Add
                </Button>
              </div>
            </Field>

            <div className="album-folder-summary-bar">
              <span className="tabular-nums">
                {selectedRows.length === 0
                  ? "No folders selected yet."
                  : `${selectedRows.length} folder${selectedRows.length === 1 ? "" : "s"} selected · Depth ${maxDepth}`}
              </span>
              <span>Read-only · Originals stay in Drive</span>
            </div>
          </Fieldset>
        </div>
      </form>
    </section>
  );
}
