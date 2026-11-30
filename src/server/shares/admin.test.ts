import { describe, expect, it, vi } from "vitest";

import type {
  AdminRecipientRecord,
  AdminShareDetailRecord,
  AdminShareRecord,
  ShareAdminRepository,
} from "./admin-repository";
import {
  ShareNotFoundError,
  ShareValidationError,
  createShareAdminService,
  type ShareAdminDeps,
} from "./admin";

const now = new Date("2026-11-15T10:00:00Z");
const ALBUM_ID = "00000000-0000-4000-8000-000000000001";
const SHARE_ID = "20000000-0000-4000-8000-000000000001";
const PHOTO_1 = "10000000-0000-4000-8000-000000000001";
const PHOTO_2 = "10000000-0000-4000-8000-000000000002";

const summary: AdminShareRecord = {
  id: SHARE_ID,
  albumId: ALBUM_ID,
  slug: "share-slug",
  mode: "public",
  expiresAt: null,
  allowDownload: true,
  allowedQualities: ["original", "web"],
  stripMetadata: null,
  branding: null,
  createdAt: now,
  hasPassword: false,
  photoCount: 0,
  recipientCount: 0,
  visits: 0,
  uniqueVisitors: 0,
  favoritesCount: 0,
  photoViews: 0,
  downloadsOriginal: 0,
  downloadsWeb: 0,
  lastVisitAt: null,
};

const recipient: AdminRecipientRecord = {
  id: "30000000-0000-4000-8000-000000000001",
  email: "guest@example.com",
  expiresAt: new Date("2026-11-22T10:00:00Z"),
  usedAt: null,
  createdAt: now,
};

function detailRow(overrides: Partial<AdminShareDetailRecord> = {}): AdminShareDetailRecord {
  return { ...summary, photoIds: null, recipients: [], ...overrides };
}

function repository(overrides: Partial<ShareAdminRepository> = {}): ShareAdminRepository {
  return {
    albumOwnedBy: vi.fn(async () => true),
    findOwnedShare: vi.fn(async () => ({
      albumId: ALBUM_ID,
      slug: summary.slug,
      mode: summary.mode,
      hasPassword: false,
    })),
    listByAlbum: vi.fn(async () => [summary]),
    listAll: vi.fn(async () => ({
      rows: [{ ...summary, albumTitle: "Album", albumSlug: "album" }],
      total: 1,
    })),
    findDetail: vi.fn(async () => detailRow()),
    createShare: vi.fn(async () => SHARE_ID),
    updateShare: vi.fn(async () => {}),
    revokeShare: vi.fn(async () => {}),
    deleteShare: vi.fn(async () => {}),
    photoIdsInAlbum: vi.fn(async (_albumId, ids) => ids),
    listRecipients: vi.fn(async () => []),
    upsertRecipient: vi.fn(async (_shareId, email) => ({ ...recipient, email })),
    replaceRecipientToken: vi.fn(async () => recipient),
    removeRecipient: vi.fn(async () => {}),
    ...overrides,
  };
}

function build(
  overrides: Partial<ShareAdminRepository> = {},
  depOverrides: Partial<Pick<ShareAdminDeps, "onMagicLinkIssued">> = {},
) {
  const repo = repository(overrides);
  const hashPassword = vi.fn(async (password: string) => `hash:${password}`);
  const service = createShareAdminService({
    repository: repo,
    hashPassword,
    baseUrl: () => "https://gallery.test/",
    now: () => now,
    ...depOverrides,
  });

  return { repo, service, hashPassword };
}

describe("share index", () => {
  it("maps album title and slug onto the row", async () => {
    const { service } = build();

    const page = await service.listAll("user-1", { page: 2, limit: 5 });

    expect(page).toMatchObject({ total: 1, page: 2, limit: 5 });
    expect(page.shares[0]).toMatchObject({
      albumTitle: "Album",
      albumSlug: "album",
      id: SHARE_ID,
      visits: 0,
    });
  });

  it("clamps the page and limit and defaults the sort to newest", async () => {
    const { repo, service } = build();

    await service.listAll("user-1", { page: 0, limit: 500 });

    expect(repo.listAll).toHaveBeenCalledWith("user-1", {
      mode: undefined,
      expired: undefined,
      search: undefined,
      sort: "newest",
      offset: 0,
      limit: 50,
    });
  });

  it("passes filters through to the repository", async () => {
    const { repo, service } = build();

    await service.listAll("user-1", {
      mode: "magic_link",
      expired: false,
      search: "harbour",
      sort: "expiring",
      page: 3,
      limit: 10,
    });

    expect(repo.listAll).toHaveBeenCalledWith("user-1", {
      mode: "magic_link",
      expired: false,
      search: "harbour",
      sort: "expiring",
      offset: 20,
      limit: 10,
    });
  });
});

describe("list and detail", () => {
  it("rejects an album owned by someone else", async () => {
    const { service } = build({ albumOwnedBy: vi.fn(async () => false) });

    await expect(service.list("user-1", ALBUM_ID)).rejects.toBeInstanceOf(ShareNotFoundError);
  });

  it("maps dates to ISO and a zero subset to null", async () => {
    const { service } = build({
      listByAlbum: vi.fn(async () => [
        {
          ...summary,
          visits: 12,
          lastVisitAt: "2026-11-20 09:30:00+00",
        },
      ]),
    });

    const shares = await service.list("user-1", ALBUM_ID);

    expect(shares[0]).toMatchObject({
      id: SHARE_ID,
      photoCount: null,
      createdAt: now.toISOString(),
      expiresAt: null,
      visits: 12,
      lastVisitAt: "2026-11-20T09:30:00.000Z",
    });
  });

  it("reports a never-opened share as zero visits", async () => {
    const { service } = build();

    const shares = await service.list("user-1", ALBUM_ID);

    expect(shares[0]).toMatchObject({
      visits: 0,
      uniqueVisitors: 0,
      favoritesCount: 0,
      photoViews: 0,
      downloadsOriginal: 0,
      downloadsWeb: 0,
      lastVisitAt: null,
      revokedAt: null,
    });
  });

  it("maps analytics breakdown counters and revokedAt when present", async () => {
    const { service } = build({
      listByAlbum: vi.fn(async () => [
        {
          ...summary,
          visits: 15,
          uniqueVisitors: 4,
          favoritesCount: 7,
          photoViews: 42,
          downloadsOriginal: 2,
          downloadsWeb: 5,
          revokedAt: new Date("2026-11-21T12:00:00Z"),
        },
      ]),
    });

    const shares = await service.list("user-1", ALBUM_ID);

    expect(shares[0]).toMatchObject({
      visits: 15,
      uniqueVisitors: 4,
      favoritesCount: 7,
      photoViews: 42,
      downloadsOriginal: 2,
      downloadsWeb: 5,
      revokedAt: "2026-11-21T12:00:00.000Z",
    });
  });

  it("returns null for a share that is not owned", async () => {
    const { service } = build({ findDetail: vi.fn(async () => null) });

    expect(await service.detail("user-1", SHARE_ID)).toBeNull();
  });
});

describe("create", () => {
  it("hashes the password and keeps the defaults", async () => {
    const { service, repo, hashPassword } = build();

    const result = await service.create("user-1", ALBUM_ID, {
      mode: "password",
      password: "very-secret",
    });

    expect(hashPassword).toHaveBeenCalledWith("very-secret");
    expect(repo.createShare).toHaveBeenCalledWith(
      expect.objectContaining({
        albumId: ALBUM_ID,
        mode: "password",
        passwordHash: "hash:very-secret",
        allowDownload: true,
        allowedQualities: ["original", "web"],
        photoIds: null,
      }),
    );
    expect(result.share.id).toBe(SHARE_ID);
    expect(result.links).toEqual([]);
  });

  it("refuses a password share without a password", async () => {
    const { service } = build();

    await expect(
      service.create("user-1", ALBUM_ID, { mode: "password" }),
    ).rejects.toBeInstanceOf(ShareValidationError);
  });

  it("rejects photos that are not in the album", async () => {
    const { service } = build({
      photoIdsInAlbum: vi.fn(async () => [PHOTO_1]),
    });

    await expect(
      service.create("user-1", ALBUM_ID, {
        mode: "public",
        photoIds: [PHOTO_1, PHOTO_2],
      }),
    ).rejects.toBeInstanceOf(ShareValidationError);
  });

  it("issues one link per recipient and stores only hashes", async () => {
    const { service, repo } = build({
      findDetail: vi.fn(async () => detailRow({ mode: "magic_link", slug: "share-slug" })),
    });

    const result = await service.create("user-1", ALBUM_ID, {
      mode: "magic_link",
      recipients: ["Guest@Example.com", "guest@example.com"],
    });

    expect(repo.upsertRecipient).toHaveBeenCalledTimes(1);
    expect(repo.upsertRecipient).toHaveBeenCalledWith(
      SHARE_ID,
      "guest@example.com",
      expect.stringMatching(/^[0-9a-f]{64}$/),
      expect.any(Date),
    );
    expect(result.links).toHaveLength(1);
    expect(result.links[0].url).toMatch(/^https:\/\/gallery\.test\/s\/share-slug\?token=/);
    expect(result.links[0].expiresAt).toBe("2026-11-22T10:00:00.000Z");
  });

  it("removes a half-created share when recipient issuance fails", async () => {
    const { service, repo } = build({
      findDetail: vi.fn(async () => detailRow({ mode: "magic_link" })),
      upsertRecipient: vi.fn(async () => {
        throw new Error("database went away");
      }),
    });

    await expect(
      service.create("user-1", ALBUM_ID, {
        mode: "magic_link",
        recipients: ["guest@example.com"],
      }),
    ).rejects.toThrow("database went away");

    expect(repo.deleteShare).toHaveBeenCalledWith(SHARE_ID);
  });
});

describe("update", () => {
  it("requires a password when switching to password mode without a hash", async () => {
    const { service } = build();

    await expect(
      service.update("user-1", SHARE_ID, { mode: "password" }),
    ).rejects.toBeInstanceOf(ShareValidationError);
  });

  it("hashes a new password and patches only what was sent", async () => {
    const { service, repo, hashPassword } = build();

    await service.update("user-1", SHARE_ID, {
      mode: "password",
      password: "very-secret",
      allowDownload: false,
    });

    expect(hashPassword).toHaveBeenCalledWith("very-secret");
    expect(repo.updateShare).toHaveBeenCalledWith(SHARE_ID, {
      mode: "password",
      passwordHash: "hash:very-secret",
      expiresAt: undefined,
      allowDownload: false,
      allowedQualities: undefined,
      stripMetadata: undefined,
      branding: undefined,
      photoIds: undefined,
    });
  });

  it("clears the subset with null and validates the ids", async () => {
    const { service, repo } = build();

    await service.setPhotos("user-1", SHARE_ID, null);

    expect(repo.updateShare).toHaveBeenCalledWith(
      SHARE_ID,
      expect.objectContaining({ photoIds: null }),
    );
  });

  it("404s a share that is not owned", async () => {
    const { service } = build({ findOwnedShare: vi.fn(async () => null) });

    await expect(service.update("user-1", SHARE_ID, {})).rejects.toBeInstanceOf(
      ShareNotFoundError,
    );
  });

  it("refuses to modify a revoked share", async () => {
    const { service, repo } = build({
      findOwnedShare: vi.fn(async () => ({
        albumId: ALBUM_ID,
        slug: summary.slug,
        mode: "magic_link" as const,
        hasPassword: false,
        revokedAt: now,
      })),
    });

    await expect(
      service.update("user-1", SHARE_ID, { allowDownload: false }),
    ).rejects.toBeInstanceOf(ShareValidationError);
    await expect(
      service.addRecipient("user-1", SHARE_ID, "guest@example.com"),
    ).rejects.toBeInstanceOf(ShareValidationError);
    await expect(
      service.reissueMagicLink("user-1", SHARE_ID, recipient.id),
    ).rejects.toBeInstanceOf(ShareValidationError);
    expect(repo.updateShare).not.toHaveBeenCalled();
  });
});

describe("recipients", () => {
  it("refuses to add a recipient to a non magic-link share", async () => {
    const { service } = build();

    await expect(
      service.addRecipient("user-1", SHARE_ID, "guest@example.com"),
    ).rejects.toBeInstanceOf(ShareValidationError);
  });

  it("issues a fresh link for a magic-link share", async () => {
    const { service, repo } = build({
      findOwnedShare: vi.fn(async () => ({
        albumId: ALBUM_ID,
        slug: "share-slug",
        mode: "magic_link" as const,
        hasPassword: false,
      })),
    });

    const link = await service.addRecipient("user-1", SHARE_ID, "guest@example.com");

    expect(repo.upsertRecipient).toHaveBeenCalledTimes(1);
    expect(link.email).toBe("guest@example.com");
    expect(link.url).toContain("/s/share-slug?token=");
  });

  it("404s a recipient that no longer exists when reissuing", async () => {
    const { service } = build({
      findOwnedShare: vi.fn(async () => ({
        albumId: ALBUM_ID,
        slug: "share-slug",
        mode: "magic_link" as const,
        hasPassword: false,
      })),
      replaceRecipientToken: vi.fn(async () => null),
    });

    await expect(
      service.reissueMagicLink("user-1", SHARE_ID, recipient.id),
    ).rejects.toBeInstanceOf(ShareNotFoundError);
  });

  it("removes a recipient only for an owned share", async () => {
    const { service, repo } = build();

    expect(await service.removeRecipient("user-1", SHARE_ID, recipient.id)).toBe(true);
    expect(repo.removeRecipient).toHaveBeenCalledWith(SHARE_ID, recipient.id);

    const { service: foreign } = build({ findOwnedShare: vi.fn(async () => null) });
    expect(await foreign.removeRecipient("user-1", SHARE_ID, recipient.id)).toBe(false);
  });

  it("invokes onMagicLinkIssued on create, addRecipient, and reissueMagicLink and marks emailed=true when queued", async () => {
    const onMagicLinkIssued = vi.fn(async () => true);
    const { service } = build(
      {
        findDetail: vi.fn(async () => detailRow({ mode: "magic_link", slug: "share-slug" })),
        findOwnedShare: vi.fn(async () => ({
          albumId: ALBUM_ID,
          slug: "share-slug",
          mode: "magic_link" as const,
          hasPassword: false,
        })),
      },
      { onMagicLinkIssued },
    );

    const created = await service.create("user-1", ALBUM_ID, {
      mode: "magic_link",
      recipients: ["first@example.com"],
    });
    const added = await service.addRecipient("user-1", SHARE_ID, "second@example.com");
    const reissued = await service.reissueMagicLink("user-1", SHARE_ID, recipient.id);

    expect(created.links[0].emailed).toBe(true);
    expect(added.emailed).toBe(true);
    expect(reissued.emailed).toBe(true);

    expect(onMagicLinkIssued).toHaveBeenCalledTimes(3);
    expect(onMagicLinkIssued).toHaveBeenNthCalledWith(1, {
      shareId: SHARE_ID,
      slug: "share-slug",
      link: expect.objectContaining({
        recipientId: created.links[0].recipientId,
        email: "first@example.com",
        url: created.links[0].url,
        expiresAt: created.links[0].expiresAt,
      }),
    });
    expect(onMagicLinkIssued).toHaveBeenNthCalledWith(2, {
      shareId: SHARE_ID,
      slug: "share-slug",
      link: expect.objectContaining({
        recipientId: added.recipientId,
        email: "second@example.com",
        url: added.url,
        expiresAt: added.expiresAt,
      }),
    });
    expect(onMagicLinkIssued).toHaveBeenNthCalledWith(3, {
      shareId: SHARE_ID,
      slug: "share-slug",
      link: expect.objectContaining({
        recipientId: reissued.recipientId,
        email: reissued.email,
        url: reissued.url,
        expiresAt: reissued.expiresAt,
      }),
    });
  });

  it("marks emailed=false when SMTP is disabled or onMagicLinkIssued is omitted", async () => {
    const onMagicLinkIssued = vi.fn(async () => false);
    const { service: smtpOff } = build(
      {
        findDetail: vi.fn(async () => detailRow({ mode: "magic_link", slug: "share-slug" })),
        findOwnedShare: vi.fn(async () => ({
          albumId: ALBUM_ID,
          slug: "share-slug",
          mode: "magic_link" as const,
          hasPassword: false,
        })),
      },
      { onMagicLinkIssued },
    );

    const createdOff = await smtpOff.create("user-1", ALBUM_ID, {
      mode: "magic_link",
      recipients: ["guest@example.com"],
    });
    const reissuedOff = await smtpOff.reissueMagicLink("user-1", SHARE_ID, recipient.id);

    expect(createdOff.links[0].emailed).toBe(false);
    expect(reissuedOff.emailed).toBe(false);

    const { service: noHook } = build({
      findDetail: vi.fn(async () => detailRow({ mode: "magic_link", slug: "share-slug" })),
    });
    const createdNoHook = await noHook.create("user-1", ALBUM_ID, {
      mode: "magic_link",
      recipients: ["guest@example.com"],
    });
    expect(createdNoHook.links[0].emailed).toBe(false);
  });

  it("still returns copyable links with emailed=false if onMagicLinkIssued throws and redacts tokens from logs", async () => {
    const onMagicLinkIssued = vi.fn(async ({ link }) => {
      throw new Error(`queue down for ${link.url} password=secret-pass`);
    });
    const { service, repo } = build(
      {
        findDetail: vi.fn(async () => detailRow({ mode: "magic_link", slug: "share-slug" })),
        findOwnedShare: vi.fn(async () => ({
          albumId: ALBUM_ID,
          slug: "share-slug",
          mode: "magic_link" as const,
          hasPassword: false,
        })),
      },
      { onMagicLinkIssued },
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const created = await service.create("user-1", ALBUM_ID, {
        mode: "magic_link",
        recipients: ["guest@example.com"],
      });
      const reissued = await service.reissueMagicLink("user-1", SHARE_ID, recipient.id);

      expect(created.links).toHaveLength(1);
      expect(created.links[0].url).toContain("/s/share-slug?token=");
      expect(created.links[0].emailed).toBe(false);
      expect(reissued.url).toContain("/s/share-slug?token=");
      expect(reissued.emailed).toBe(false);
      expect(repo.deleteShare).not.toHaveBeenCalled();

      const logged = errorSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).not.toContain("secret-pass");
      expect(logged).not.toContain(created.links[0].url.split("token=")[1]);
      expect(logged).not.toContain(reissued.url.split("token=")[1]);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("remove", () => {
  it("soft-revokes an owned share and reports a missing one", async () => {
    const { service, repo } = build();

    expect(await service.remove("user-1", SHARE_ID)).toBe(true);
    expect(repo.revokeShare).toHaveBeenCalledWith(SHARE_ID, now);
    expect(repo.deleteShare).not.toHaveBeenCalled();

    const { service: foreign } = build({ findOwnedShare: vi.fn(async () => null) });
    expect(await foreign.remove("user-1", SHARE_ID)).toBe(false);
  });

  it("is idempotent when the share is already revoked", async () => {
    const { service, repo } = build({
      findOwnedShare: vi.fn(async () => ({
        albumId: ALBUM_ID,
        slug: summary.slug,
        mode: summary.mode,
        hasPassword: false,
        revokedAt: new Date("2026-11-14T10:00:00Z"),
      })),
    });

    expect(await service.remove("user-1", SHARE_ID)).toBe(true);
    expect(repo.revokeShare).not.toHaveBeenCalled();
    expect(repo.deleteShare).not.toHaveBeenCalled();
  });
});

describe("role-based scoping", () => {
  it("passes null owner scope for admins and userId for members", async () => {
    const { service, repo } = build();
    const admin = { userId: "admin-1", role: "admin" as const };
    const member = { userId: "member-1", role: "member" as const };

    await service.list(admin, ALBUM_ID);
    expect(repo.albumOwnedBy).toHaveBeenLastCalledWith(ALBUM_ID, null);
    expect(repo.listByAlbum).toHaveBeenLastCalledWith(ALBUM_ID, null);

    await service.list(member, ALBUM_ID);
    expect(repo.albumOwnedBy).toHaveBeenLastCalledWith(ALBUM_ID, "member-1");
    expect(repo.listByAlbum).toHaveBeenLastCalledWith(ALBUM_ID, "member-1");

    await service.listAll(admin, {});
    expect(repo.listAll).toHaveBeenLastCalledWith(null, expect.any(Object));

    await service.listAll(member, {});
    expect(repo.listAll).toHaveBeenLastCalledWith("member-1", expect.any(Object));

    await service.detail(admin, SHARE_ID);
    expect(repo.findDetail).toHaveBeenLastCalledWith(SHARE_ID, null);

    await service.detail(member, SHARE_ID);
    expect(repo.findDetail).toHaveBeenLastCalledWith(SHARE_ID, "member-1");
  });
});
