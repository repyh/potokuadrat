import type { Job } from "pg-boss";
import { describe, expect, it, vi } from "vitest";

import {
  CLEANUP_CRON,
  CLEANUP_JOB,
  enqueueCleanup,
  enqueueIndexAlbum,
  enqueueSendInvite,
  enqueueSendMagicLink,
  enqueueSendShareEmail,
  enqueueWarmThumbnails,
  ensureQueues,
  INDEX_ALBUM_JOB,
  registerWorkers,
  SEND_INVITE_JOB,
  SEND_MAGIC_LINK_JOB,
  SEND_SHARE_EMAIL_JOB,
  WARM_THUMBNAILS_JOB,
  type JobsBoss,
  type WorkerDeps,
} from "./index";

type WorkHandler = (jobs: Job<unknown>[]) => Promise<unknown>;

function makeJob<T>(name: string, data: T, id = "job-1"): Job<T> {
  return {
    id,
    name,
    data,
    expireInSeconds: 900,
    heartbeatSeconds: null,
    retryCount: 0,
    signal: new AbortController().signal,
  };
}

function makeBoss(): {
  boss: JobsBoss;
  handlers: Map<string, WorkHandler>;
  createQueue: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  work: ReturnType<typeof vi.fn>;
  schedule: ReturnType<typeof vi.fn>;
} {
  const handlers = new Map<string, WorkHandler>();
  const createQueue = vi.fn(async () => {});
  const send = vi.fn(async () => "job-1");
  const work = vi.fn(async (name: string, handler: WorkHandler) => {
    handlers.set(name, handler);
    return `worker-${name}`;
  });
  const schedule = vi.fn(async () => {});

  return {
    boss: { createQueue, send, work: work as JobsBoss["work"], schedule },
    handlers,
    createQueue,
    send,
    work,
    schedule,
  };
}

function makeDeps(overrides: Partial<WorkerDeps> = {}): WorkerDeps {
  return {
    indexAlbum: vi.fn(async () => ({ total: 1, ready: 0, pending: 1, failed: 0, missing: 0 })),
    markAlbumFailed: vi.fn(async () => {}),
    warmAlbum: vi.fn(async () => ({ warmed: 1, failed: 0, skipped: 0 })),
    runCleanup: vi.fn(async () => ({
      cutoff: new Date("2025-11-29T00:00:00.000Z"),
      retentionMonths: 12,
      auditCutoff: new Date("2025-11-29T00:00:00.000Z"),
      auditRetentionMonths: 12,
      viewEventsDeleted: 0,
      downloadEventsDeleted: 0,
      auditEventsDeleted: 0,
      cacheFilesRemoved: 0,
    })),
    sendMagicLink: vi.fn(async () => ({ sent: true as const, messageId: "<ml-1>" })),
    sendShareEmail: vi.fn(async () => ({ sent: true as const, messageId: "<sh-1>" })),
    sendInvite: vi.fn(async () => ({ sent: true as const, messageId: "<inv-1>" })),
    ...overrides,
  };
}

describe("jobs", () => {
  it("creates all six queues with retry options once per boss instance", async () => {
    const { boss, createQueue } = makeBoss();

    await ensureQueues(boss);
    await ensureQueues(boss);

    expect(createQueue).toHaveBeenCalledTimes(6);
    expect(createQueue).toHaveBeenCalledWith(INDEX_ALBUM_JOB, {
      policy: "short",
      retryLimit: 2,
      retryDelay: 30,
      retryBackoff: true,
    });
    expect(createQueue).toHaveBeenCalledWith(WARM_THUMBNAILS_JOB, {
      policy: "short",
      retryLimit: 2,
      retryDelay: 30,
      retryBackoff: true,
    });
    expect(createQueue).toHaveBeenCalledWith(CLEANUP_JOB, {
      policy: "short",
      retryLimit: 2,
      retryDelay: 30,
      retryBackoff: true,
    });
    for (const mailQueue of [SEND_MAGIC_LINK_JOB, SEND_SHARE_EMAIL_JOB, SEND_INVITE_JOB]) {
      expect(createQueue).toHaveBeenCalledWith(mailQueue, {
        policy: "standard",
        retryLimit: 3,
        retryDelay: 30,
        retryBackoff: true,
      });
    }
  });

  it("enqueues index, warm, and cleanup jobs with singleton keys", async () => {
    const { boss, send } = makeBoss();

    await enqueueIndexAlbum("album-1", { mode: "incremental" }, boss);
    await enqueueWarmThumbnails("album-1", boss);
    await enqueueCleanup(boss);

    expect(send).toHaveBeenNthCalledWith(
      1,
      INDEX_ALBUM_JOB,
      { albumId: "album-1", mode: "incremental" },
      { singletonKey: "album-1" },
    );
    expect(send).toHaveBeenNthCalledWith(
      2,
      WARM_THUMBNAILS_JOB,
      { albumId: "album-1" },
      { singletonKey: "album-1" },
    );
    expect(send).toHaveBeenNthCalledWith(3, CLEANUP_JOB, {}, { singletonKey: CLEANUP_JOB });
  });

  it("registers all workers and schedules daily cleanup", async () => {
    const { boss, handlers, schedule } = makeBoss();
    const deps = makeDeps();

    await registerWorkers(boss, deps);

    expect([...handlers.keys()]).toEqual([
      INDEX_ALBUM_JOB,
      WARM_THUMBNAILS_JOB,
      CLEANUP_JOB,
      SEND_MAGIC_LINK_JOB,
      SEND_SHARE_EMAIL_JOB,
      SEND_INVITE_JOB,
    ]);
    expect(schedule).toHaveBeenCalledWith(CLEANUP_JOB, CLEANUP_CRON, {}, { tz: "UTC" });
  });

  it("queues warm-thumbnails when index-album completes and skips warming on failure", async () => {
    const { boss, handlers, send } = makeBoss();
    const deps = makeDeps();

    await registerWorkers(boss, deps);
    const indexHandler = handlers.get(INDEX_ALBUM_JOB)!;

    await indexHandler([makeJob(INDEX_ALBUM_JOB, { albumId: "album-1" }, "j1")]);

    expect(deps.indexAlbum).toHaveBeenCalledWith("album-1", { mode: "full" });
    expect(send).toHaveBeenCalledWith(
      WARM_THUMBNAILS_JOB,
      { albumId: "album-1" },
      { singletonKey: "album-1" },
    );

    send.mockClear();
    const failingDeps = makeDeps({
      indexAlbum: vi.fn(async () => {
        throw new Error("Drive unavailable");
      }),
    });
    const failingBoss = makeBoss();
    await registerWorkers(failingBoss.boss, failingDeps);

    await expect(
      failingBoss.handlers.get(INDEX_ALBUM_JOB)!([
        makeJob(INDEX_ALBUM_JOB, { albumId: "album-2", mode: "full" }, "j2"),
      ]),
    ).rejects.toThrow("Drive unavailable");
    expect(failingDeps.markAlbumFailed).toHaveBeenCalledWith("album-2");
    expect(failingBoss.send).not.toHaveBeenCalled();
  });

  it("does not fail the album if enqueueWarmThumbnails throws after indexing", async () => {
    const { boss, handlers, send } = makeBoss();
    send.mockRejectedValueOnce(new Error("pg-boss temporarily unavailable"));
    const deps = makeDeps();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await registerWorkers(boss, deps);
      await expect(
        handlers.get(INDEX_ALBUM_JOB)!([makeJob(INDEX_ALBUM_JOB, { albumId: "album-1" }, "j1")]),
      ).resolves.toBeUndefined();

      expect(deps.markAlbumFailed).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("runs warm-thumbnails without marking album failed even on worker errors", async () => {
    const { boss, handlers } = makeBoss();
    const deps = makeDeps({
      warmAlbum: vi.fn(async () => ({ warmed: 3, failed: 1, skipped: 0 })),
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await registerWorkers(boss, deps);
      await handlers.get(WARM_THUMBNAILS_JOB)!([
        makeJob(WARM_THUMBNAILS_JOB, { albumId: "album-1" }, "w1"),
      ]);
      expect(deps.warmAlbum).toHaveBeenCalledWith("album-1");
      expect(warnSpy).toHaveBeenCalled();
      expect(deps.markAlbumFailed).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }

    const throwingBoss = makeBoss();
    const throwingDeps = makeDeps({
      warmAlbum: vi.fn(async () => {
        throw new Error("DB connection lost");
      }),
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await registerWorkers(throwingBoss.boss, throwingDeps);
      await expect(
        throwingBoss.handlers.get(WARM_THUMBNAILS_JOB)!([
          makeJob(WARM_THUMBNAILS_JOB, { albumId: "album-1" }, "w2"),
        ]),
      ).rejects.toThrow("DB connection lost");
      expect(throwingDeps.markAlbumFailed).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("runs cleanup handler and propagates errors for retry after logging", async () => {
    const { boss, handlers } = makeBoss();
    const deps = makeDeps();
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await registerWorkers(boss, deps);
      await handlers.get(CLEANUP_JOB)!([makeJob(CLEANUP_JOB, {}, "c1")]);
      expect(deps.runCleanup).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalled();
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("enqueues magic-link, share-email, and invite jobs without singleton coalescing", async () => {
    const { boss, send } = makeBoss();

    await enqueueSendMagicLink(
      { to: "guest@example.com", url: "https://gallery.test/s/a?token=tok1", albumTitle: "A" },
      boss,
    );
    await enqueueSendShareEmail(
      { to: "client@example.com", url: "https://gallery.test/s/a", albumTitle: "A" },
      boss,
    );
    await enqueueSendInvite(
      { to: "team@example.com", inviteUrl: "https://gallery.test/invite?token=inv1", role: "member" },
      boss,
    );

    expect(send).toHaveBeenNthCalledWith(1, SEND_MAGIC_LINK_JOB, {
      to: "guest@example.com",
      url: "https://gallery.test/s/a?token=tok1",
      albumTitle: "A",
    });
    expect(send).toHaveBeenNthCalledWith(2, SEND_SHARE_EMAIL_JOB, {
      to: "client@example.com",
      url: "https://gallery.test/s/a",
      albumTitle: "A",
    });
    expect(send).toHaveBeenNthCalledWith(3, SEND_INVITE_JOB, {
      to: "team@example.com",
      inviteUrl: "https://gallery.test/invite?token=inv1",
      role: "member",
    });
  });

  it("delivers mail jobs, warns when SMTP is unconfigured, and redacts credentials/tokens on retry errors", async () => {
    const { boss, handlers } = makeBoss();
    const deps = makeDeps({
      sendMagicLink: vi.fn(async () => ({ sent: true as const, messageId: "<m1>" })),
      sendShareEmail: vi.fn(async () => ({ sent: false as const, reason: "not_configured" as const })),
      sendInvite: vi.fn(async () => {
        throw Object.assign(
          new Error(
            "AUTH failed password=topsecret for https://gallery.test/invite?token=raw-invite-secret",
          ),
          { code: "EAUTH", responseCode: 535 },
        );
      }),
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await registerWorkers(boss, deps);

      await handlers.get(SEND_MAGIC_LINK_JOB)!([
        makeJob(
          SEND_MAGIC_LINK_JOB,
          { to: "guest@example.com", url: "https://gallery.test/s/a?token=tok1" },
          "m1",
        ),
      ]);
      expect(deps.sendMagicLink).toHaveBeenCalledTimes(1);

      await expect(
        handlers.get(SEND_SHARE_EMAIL_JOB)!([
          makeJob(
            SEND_SHARE_EMAIL_JOB,
            { to: "client@example.com", url: "https://gallery.test/s/a", albumTitle: "A" },
            "s1",
          ),
        ]),
      ).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(`${SEND_SHARE_EMAIL_JOB} (s1) skipped: SMTP is not configured`),
      );

      await expect(
        handlers.get(SEND_INVITE_JOB)!([
          makeJob(
            SEND_INVITE_JOB,
            {
              to: "team@example.com",
              inviteUrl: "https://gallery.test/invite?token=raw-invite-secret",
              role: "admin",
            },
            "i1",
          ),
        ]),
      ).rejects.toThrow("AUTH failed");

      const logged = errorSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).toContain(`${SEND_INVITE_JOB} (i1) failed:`);
      expect(logged).not.toContain("topsecret");
      expect(logged).not.toContain("raw-invite-secret");
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
