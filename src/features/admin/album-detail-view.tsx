"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type {
  AlbumDetail,
  AlbumDetailResponse,
  AlbumFolderInput,
  DriveFolderOption,
  DriveFoldersResponse,
} from "@/contracts/admin";
import type { Photo } from "@/contracts/album";
import type { ShareMode, ShareSummary } from "@/contracts/share";
import {
  deleteAlbumAction,
  reindexAlbumAction,
  updateAlbumAction,
} from "@/app/admin/albums/actions";
import {
  Alert,
  Breadcrumbs,
  Button,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Fieldset,
  Input,
  ProgressBar,
  Select,
} from "@/components/ui";

import "./album-share-parity.css";
import {
  deriveAlbumRecoveryState,
  formatIndexProgressSummary,
  indexingStatusHeadline,
  isIndexingTerminalStatus,
  type ReindexMode,
} from "./album-detail-helpers";
import { AlbumStatusPill } from "./album-display";
import { AlbumMediaWorkspace } from "./album-media-workspace";
import { extractDriveFolderId } from "./drive-folder";
import { formatCount, formatDay } from "./format";
import { ShareRevokeDialog } from "./share-revoke-dialog";

export interface AlbumDetailViewProps {
  detail: AlbumDetail;
  shares: ShareSummary[];
  initialPhotos: Photo[];
  /** Server timestamp so relative dates match between SSR and hydration. */
  now: number;
}

const MODE_LABELS: Record<ShareMode, string> = {
  public: "Public",
  password: "Password",
  magic_link: "Magic link",
};

const INDEX_POLL_INTERVAL_MS = 3000;

export function AlbumDetailView({
  detail,
  shares,
  initialPhotos,
  now,
}: AlbumDetailViewProps) {
  const router = useRouter();
  const [liveOverride, setLiveOverride] = useState<{
    base: AlbumDetail;
    detail: AlbumDetail;
  } | null>(null);
  const liveDetail = liveOverride && liveOverride.base === detail ? liveOverride.detail : detail;
  const { album, folders, progress } = liveDetail;

  const driveFoldersSectionRef = useRef<HTMLDivElement | null>(null);

  const [title, setTitle] = useState(album.title);
  const [savingTitle, setSavingTitle] = useState(false);

  const [driveFolders, setDriveFolders] = useState<AlbumFolderInput[]>(() =>
    folders.map((f) => ({
      driveFolderId: f.driveFolderId,
      name: f.name,
      recursive: f.recursive,
    })),
  );
  const [foldersDirty, setFoldersDirty] = useState(false);
  const [discoveredFolders, setDiscoveredFolders] = useState<DriveFolderOption[]>([]);
  const [loadingDriveFolders, setLoadingDriveFolders] = useState(false);
  const [selectedDiscoveredId, setSelectedDiscoveredId] = useState("");
  const [pastedFolderInput, setPastedFolderInput] = useState("");
  const [savingFolders, setSavingFolders] = useState(false);
  const [driveAccessError, setDriveAccessError] = useState(false);

  const [reindexMode, setReindexMode] = useState<ReindexMode>("full");
  const [reindexing, setReindexing] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingAlbum, setDeletingAlbum] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ShareSummary | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "danger";
    title: string;
    message: string;
  } | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (liveDetail.album.status !== "indexing") {
      return;
    }

    let cancelled = false;
    let activeController: AbortController | null = null;
    let timerId: number | null = null;

    const stopPolling = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      activeController?.abort();
      activeController = null;
    };

    const pollOnce = async () => {
      if (cancelled) {
        return;
      }
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        const res = await fetch(
          `/api/admin/albums/${encodeURIComponent(liveDetail.album.id)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!res.ok || cancelled) {
          return;
        }
        const body = (await res.json()) as Partial<AlbumDetailResponse>;
        if (!body.album || cancelled) {
          return;
        }
        const refreshed = body.album;
        setLiveOverride({ base: detail, detail: refreshed });
        if (isIndexingTerminalStatus(refreshed.album.status)) {
          stopPolling();
          router.refresh();
        }
      } catch {
        // Ignore transient polling or abort errors; the next interval retries.
      }
    };

    timerId = window.setInterval(() => {
      void pollOnce();
    }, INDEX_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [detail, liveDetail.album.id, liveDetail.album.status, router]);

  const recovery = deriveAlbumRecoveryState(liveDetail, driveAccessError);
  const progressSummary = formatIndexProgressSummary(progress);

  const focusDriveFoldersSection = () => {
    driveFoldersSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    driveFoldersSectionRef.current
      ?.querySelector<HTMLInputElement>("#detail-paste-folder")
      ?.focus();
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Copy failed",
        message: "Clipboard access was blocked by this browser.",
      });
    }
  };

  const handleSaveTitle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingTitle || !title.trim()) {
      return;
    }

    setSavingTitle(true);
    setFeedback(null);
    const result = await updateAlbumAction(album.id, { title: title.trim() });
    setSavingTitle(false);

    if (!result.ok) {
      setFeedback({ tone: "danger", title: "Update failed", message: result.error });
      return;
    }

    setLiveOverride({ base: detail, detail: result.data.album });
    setFeedback({ tone: "success", title: "Album updated", message: "Title saved." });
    router.refresh();
  };

  const handleLoadDriveFolders = async () => {
    if (loadingDriveFolders) {
      return;
    }
    setLoadingDriveFolders(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/drive/folders");
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setDriveAccessError(true);
        setFeedback({
          tone: "danger",
          title: "Folder discovery failed",
          message: body?.error ?? "Unable to list shared Drive folders.",
        });
        return;
      }

      const data = (await res.json()) as DriveFoldersResponse;
      setDriveAccessError(false);
      setDiscoveredFolders(data.folders);
      if (data.folders[0]) {
        setSelectedDiscoveredId(data.folders[0].id);
      } else {
        setFeedback({
          tone: "danger",
          title: "No folders found",
          message: "No folders are shared with the service account yet.",
        });
      }
    } catch {
      setDriveAccessError(true);
      setFeedback({
        tone: "danger",
        title: "Folder discovery failed",
        message: "Network error while loading Drive folders.",
      });
    } finally {
      setLoadingDriveFolders(false);
    }
  };

  const handleAddFolder = (folderId: string, folderName?: string) => {
    const cleanId = extractDriveFolderId(folderId);
    if (!cleanId) {
      return;
    }
    if (driveFolders.some((f) => f.driveFolderId === cleanId)) {
      setFeedback({
        tone: "danger",
        title: "Duplicate folder",
        message: "That Google Drive folder is already linked to this album.",
      });
      return;
    }

    setDriveFolders((prev) => [
      ...prev,
      { driveFolderId: cleanId, name: folderName || cleanId, recursive: true },
    ]);
    setFoldersDirty(true);
    setPastedFolderInput("");
  };

  const handleSaveDriveFolders = async () => {
    if (savingFolders || driveFolders.length === 0) {
      return;
    }

    setSavingFolders(true);
    setFeedback(null);
    const result = await updateAlbumAction(album.id, { folders: driveFolders });
    setSavingFolders(false);

    if (!result.ok) {
      if (result.error.toLowerCase().includes("not accessible")) {
        setDriveAccessError(true);
      }
      setFeedback({ tone: "danger", title: "Save failed", message: result.error });
      return;
    }

    setDriveAccessError(false);
    setFoldersDirty(false);
    setLiveOverride({ base: detail, detail: result.data.album });
    setFeedback({
      tone: "success",
      title: "Google Drive folders saved",
      message: "Updated linked folders and queued a full re-index.",
    });
    router.refresh();
  };

  const handleReindex = async (mode: ReindexMode = reindexMode) => {
    if (reindexing) {
      return;
    }

    setReindexing(true);
    setFeedback(null);
    const result = await reindexAlbumAction(album.id, mode);
    setReindexing(false);

    if (!result.ok) {
      setFeedback({
        tone: "danger",
        title: "Re-index failed",
        message: result.error,
      });
      return;
    }

    setLiveOverride({
      base: detail,
      detail: {
        ...liveDetail,
        album: { ...liveDetail.album, status: "indexing" },
      },
    });
    setFeedback({
      tone: "success",
      title: mode === "incremental" ? "Incremental re-index queued" : "Full re-index queued",
      message:
        mode === "incremental"
          ? "Scanning linked Drive folders for new or updated files."
          : "Re-scanning every linked Drive folder and checking for removed files.",
    });
    router.refresh();
  };

  const handleDeleteAlbum = async () => {
    if (deletingAlbum) {
      return;
    }
    setDeletingAlbum(true);
    const result = await deleteAlbumAction(album.id);
    setDeletingAlbum(false);

    if (!result.ok) {
      setDeleteDialogOpen(false);
      setFeedback({ tone: "danger", title: "Delete failed", message: result.error });
      return;
    }

    router.push("/admin/albums");
    router.refresh();
  };

  return (
    <section className="admin-page" aria-labelledby="album-detail-heading">
      <Breadcrumbs
        items={[
          { label: "Albums", href: "/admin/albums" },
          { label: album.title },
        ]}
      />

      <header className="admin-page-header">
        <div>
          <div className="admin-page-title">
            <h1 id="album-detail-heading">{album.title}</h1>
            <AlbumStatusPill status={album.status} />
          </div>
          <p className="auth-lede">
            <span className="tabular-nums">{formatCount(album.photoCount)}</span>{" "}
            {album.photoCount === 1 ? "photo" : "photos"} ·{" "}
            <span className="tabular-nums">{formatCount(folders.length)}</span> Drive{" "}
            {folders.length === 1 ? "folder" : "folders"} · /{album.slug}
          </p>
        </div>

        <div className="album-detail-header-actions">
          <div className="album-reindex-control">
            <div className="album-reindex-mode">
              <Select
                aria-label="Re-index mode"
                value={reindexMode}
                disabled={reindexing}
                onChange={(event) => setReindexMode(event.target.value as ReindexMode)}
                options={[
                  { value: "full", label: "Full re-index" },
                  { value: "incremental", label: "Incremental" },
                ]}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={reindexing}
              onClick={() => void handleReindex(reindexMode)}
            >
              Re-index
            </Button>
          </div>

          <Link
            href={`/admin/shares/new?album=${encodeURIComponent(album.id)}`}
            className="ui-btn ui-btn-primary ui-btn-md"
          >
            <span className="ui-btn-label">Create share →</span>
          </Link>
        </div>
      </header>

      {feedback && (
        <Alert
          tone={feedback.tone}
          title={feedback.title}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.message}
        </Alert>
      )}

      {recovery.showIndexingFailed && (
        <Alert
          tone="danger"
          title="Indexing failed"
          action={
            <div className="album-recovery-actions">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={reindexing}
                onClick={() => void handleReindex("full")}
              >
                Re-index album →
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={focusDriveFoldersSection}
              >
                Point to another folder →
              </Button>
            </div>
          }
        >
          Drive returned no readable images or the linked folder could not be read. The owner
          still sees the album.
        </Alert>
      )}

      {recovery.showDriveAccessLost && (
        <Alert
          tone="warning"
          title="Folder no longer shared"
          action={
            <div className="album-recovery-actions">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={focusDriveFoldersSection}
              >
                Point to another folder →
              </Button>
              <Link href="/admin/drive" className="ui-btn ui-btn-ghost ui-btn-sm">
                <span className="ui-btn-label">Open Drive settings →</span>
              </Link>
            </div>
          }
        >
          The service account lost access to the linked Drive folder, or its files were
          removed. Clients see the unavailable state until another folder is connected.
        </Alert>
      )}

      <div
        className={`album-index-strip ${album.status === "failed" ? "is-failed" : ""}`.trim()}
        role="region"
        aria-label="Indexing progress"
      >
        <div className="album-index-strip-head">
          <div className="album-index-strip-title">
            <span>{indexingStatusHeadline(album.status)}</span>
            {album.status === "indexing" && (
              <span className="album-index-strip-polling">Auto-updating…</span>
            )}
          </div>
          <span className="album-index-strip-counts">{progressSummary}</span>
        </div>

        <ProgressBar
          label="Indexed thumbnails"
          value={progress.ready}
          max={Math.max(1, progress.total)}
        />
      </div>

      <Fieldset
        legend="Album Details"
        description="Update the display title for this album."
      >
        <form onSubmit={handleSaveTitle} className="admin-dialog-stack" noValidate>
          <div className="specimen-form-grid">
            <Field htmlFor="detail-album-title" label="Album title">
              <Input
                id="detail-album-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={savingTitle}
                required
              />
            </Field>
          </div>
          <div>
            <Button type="submit" variant="secondary" loading={savingTitle}>
              Save title
            </Button>
          </div>
        </form>
      </Fieldset>

      <div id="album-drive-folders" ref={driveFoldersSectionRef}>
        <Fieldset
          legend="Google Drive"
          description="Manage linked Google Drive folders, subfolder recursion, and indexing."
        >
          {driveFolders.length > 0 && (
            <div className="admin-folder-list">
              {driveFolders.map((folder) => (
                <div key={folder.driveFolderId} className="admin-folder-row">
                  <div className="admin-table-primary">
                    <strong>{folder.name || folder.driveFolderId}</strong>
                    <span className="admin-table-sub">{folder.driveFolderId}</span>
                  </div>

                  <Checkbox
                    id={`recursive-${folder.driveFolderId}`}
                    checked={folder.recursive ?? true}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDriveFolders((prev) =>
                        prev.map((item) =>
                          item.driveFolderId === folder.driveFolderId
                            ? { ...item, recursive: checked }
                            : item,
                        ),
                      );
                      setFoldersDirty(true);
                    }}
                    label="Include subfolders"
                  />

                  {driveFolders.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDriveFolders((prev) =>
                          prev.filter((item) => item.driveFolderId !== folder.driveFolderId),
                        );
                        setFoldersDirty(true);
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          <Field
            htmlFor="detail-paste-folder"
            label="Add Drive folder by ID or URL"
          >
            <div className="admin-input-row">
              <Input
                id="detail-paste-folder"
                value={pastedFolderInput}
                onChange={(e) => setPastedFolderInput(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
              />
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={!pastedFolderInput.trim()}
                onClick={() => handleAddFolder(pastedFolderInput)}
              >
                Add folder
              </Button>
            </div>
          </Field>

          <Field
            htmlFor="detail-discovered-folder"
            label="Shared folders"
          >
            {discoveredFolders.length > 0 ? (
              <div className="admin-input-row">
                <Select
                  id="detail-discovered-folder"
                  value={selectedDiscoveredId}
                  onChange={(e) => setSelectedDiscoveredId(e.target.value)}
                  options={discoveredFolders.map((f) => ({
                    value: f.id,
                    label: f.name,
                  }))}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    const chosen = discoveredFolders.find(
                      (f) => f.id === selectedDiscoveredId,
                    );
                    if (chosen) {
                      handleAddFolder(chosen.id, chosen.name);
                    }
                  }}
                >
                  Add selected
                </Button>
              </div>
            ) : (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={loadingDriveFolders}
                  onClick={() => void handleLoadDriveFolders()}
                >
                  Load shared folders
                </Button>
              </div>
            )}
          </Field>

          <div className="specimen-inline-cluster">
            <Button
              type="button"
              variant="secondary"
              loading={savingFolders}
              disabled={!foldersDirty || driveFolders.length === 0}
              onClick={() => void handleSaveDriveFolders()}
            >
              Save Drive folders
            </Button>
          </div>
        </Fieldset>
      </div>

      <Fieldset
        legend="Share Links"
        description="Create public, password-protected, or one-time magic-link folios for clients."
      >
        {shares.length === 0 ? (
          <EmptyState
            title="No shares for this album"
            description="Shares are the access unit; an album can carry several at once."
            action={
              <Link
                href={`/admin/shares/new?album=${encodeURIComponent(album.id)}`}
                className="ui-btn ui-btn-secondary ui-btn-sm"
              >
                <span className="ui-btn-label">Create share →</span>
              </Link>
            }
          />
        ) : (
          <>
            <div className="specimen-inline-cluster">
              <Link
                href={`/admin/shares/new?album=${encodeURIComponent(album.id)}`}
                className="ui-btn ui-btn-secondary ui-btn-sm"
              >
                <span className="ui-btn-label">New share</span>
              </Link>
            </div>

            <DataTable
              rowKeyField="id"
              columns={[
                { key: "slug", header: "Link" },
                { key: "mode", header: "Access" },
                { key: "visits", header: "Visits", numeric: true },
                { key: "expires", header: "Expires" },
                { key: "downloads", header: "Downloads" },
                { key: "actions", header: "Actions", numeric: true },
              ]}
              rows={shares.map((share) => {
                const path = `/s/${share.slug}`;
                const manageHref = `/admin/shares/${encodeURIComponent(share.id)}`;
                const expiresAt = share.expiresAt ? new Date(share.expiresAt) : null;
                const expired = expiresAt ? expiresAt.getTime() <= now : false;
                return {
                  id: share.id,
                  slug: (
                    <Link href={manageHref} className="album-share-slug-link">
                      <code>{path}</code>
                    </Link>
                  ),
                  mode: MODE_LABELS[share.mode],
                  visits: (
                    <span className="tabular-nums">{formatCount(share.visits)}</span>
                  ),
                  expires: (
                    <span className={`tabular-nums ${expired ? "admin-quiet" : ""}`.trim()}>
                      {expiresAt ? formatDay(expiresAt.toISOString()) : "Never"}
                      {expired ? " · expired" : ""}
                    </span>
                  ),
                  downloads: share.allowDownload
                    ? share.allowedQualities.join(", ")
                    : "Disabled",
                  actions: (
                    <div className="admin-table-actions">
                      <Link href={manageHref} className="ui-btn ui-btn-secondary ui-btn-sm">
                        <span className="ui-btn-label">Manage</span>
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void handleCopy(
                            share.id,
                            `${window.location.origin}${path}`,
                          )
                        }
                      >
                        {copiedKey === share.id ? "Copied" : "Copy URL"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => router.push(path)}
                      >
                        Open →
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setRevokeTarget(share)}
                      >
                        Revoke
                      </Button>
                    </div>
                  ),
                };
              })}
            />
          </>
        )}
      </Fieldset>

      <AlbumMediaWorkspace
        albumId={album.id}
        albumStatus={album.status}
        initialCoverPhotoId={album.coverPhotoId}
        initialPhotos={initialPhotos}
        missingCount={progress.missing}
        onFeedback={setFeedback}
      />

      <Fieldset
        legend="Danger Zone"
        description="Permanently delete this album, its indexed photo records, and all share links. Google Drive source files are never modified."
      >
        <div>
          <Button
            type="button"
            variant="danger"
            size="md"
            onClick={() => setDeleteDialogOpen(true)}
          >
            Delete album
          </Button>
        </div>
      </Fieldset>

      <ShareRevokeDialog
        share={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onDone={(result) => {
          setRevokeTarget(null);
          if (result.ok) {
            setFeedback({
              tone: "success",
              title: "Share revoked",
              message: "The share link has been deleted.",
            });
            router.refresh();
            return;
          }
          setFeedback({ tone: "danger", title: "Revoke failed", message: result.error });
        }}
      />

      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Delete album?"
        description="This permanently removes the album, indexed photo records, and all share links."
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deletingAlbum}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={deletingAlbum}
              onClick={() => void handleDeleteAlbum()}
            >
              Delete album
            </Button>
          </>
        }
      >
        <p className="admin-empty-copy">
          Google Drive source files are never modified or deleted.
        </p>
      </Dialog>
    </section>
  );
}
