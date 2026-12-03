import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShareRecord, ShareRepository } from "@/server/shares/repository";

const {
  findBySlug,
  rotateRecipientTokenByEmail,
  enqueueSendMagicLink,
  isSmtpConfigured,
  getAppBaseUrl,
} = vi.hoisted(() => ({
  findBySlug: vi.fn<ShareRepository["findBySlug"]>(),
  rotateRecipientTokenByEmail: vi.fn<ShareRepository["rotateRecipientTokenByEmail"]>(),
  enqueueSendMagicLink: vi.fn(),
  isSmtpConfigured: vi.fn<() => boolean>(),
  getAppBaseUrl: vi.fn<() => string>(),
}));

vi.mock("@/server/shares/runtime", () => ({
  getShareRepository: () => ({
    findBySlug,
    rotateRecipientTokenByEmail,
  }),
}));

vi.mock("@/server/jobs", () => ({
  enqueueSendMagicLink,
}));

vi.mock("@/server/mail/config", () => ({
  isSmtpConfigured,
  getAppBaseUrl,
}));

function makeShare(overrides: Partial<ShareRecord> = {}): ShareRecord {
  return {
    id: "20000000-0000-4000-8000-000000000003",
    slug: "magic-share",
    mode: "magic_link",
    passwordHash: null,
    expiresAt: null,
    revokedAt: null,
    allowDownload: true,
    allowedQualities: ["original", "web"],
    stripMetadata: null,
    albumId: "00000000-0000-4000-8000-000000000001",
    albumSlug: "album-1",
    albumTitle: "Harbour Light",
    albumStatus: "ready",
    albumBranding: null,
    photographerName: "Nadia",
    photoCount: 12,
    organizationStripMetadata: true,
    organizationAccent: "#2e6bc4",
    ...overrides,
  };
}

let ipCounter = 1;
function postRequest(body: unknown, ip = `198.51.100.${ipCounter++}`): Request {
  return new Request("http://localhost:3000/api/share/magic-share/magic/request", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

async function callRoute(request: Request, slug = "magic-share"): Promise<Response> {
  const { POST } = await import("./route");
  return POST(request, { params: Promise.resolve({ slug }) });
}

describe("POST /api/share/[slug]/magic/request", () => {
  beforeEach(() => {
    findBySlug.mockReset();
    rotateRecipientTokenByEmail.mockReset();
    enqueueSendMagicLink.mockReset();
    isSmtpConfigured.mockReset();
    getAppBaseUrl.mockReset();

    findBySlug.mockResolvedValue(makeShare());
    isSmtpConfigured.mockReturnValue(true);
    getAppBaseUrl.mockReturnValue("https://gallery.test");
  });

  it("enforces share existence, availability, expiry, and magic_link mode", async () => {
    findBySlug.mockResolvedValueOnce(null);
    expect((await callRoute(postRequest({ email: "a@example.com" }))).status).toBe(404);

    findBySlug.mockResolvedValueOnce(makeShare({ revokedAt: new Date() }));
    expect((await callRoute(postRequest({ email: "a@example.com" }))).status).toBe(404);

    findBySlug.mockResolvedValueOnce(makeShare({ albumStatus: "failed" }));
    expect((await callRoute(postRequest({ email: "a@example.com" }))).status).toBe(404);

    findBySlug.mockResolvedValueOnce(makeShare({ expiresAt: new Date(Date.now() - 60_000) }));
    expect((await callRoute(postRequest({ email: "a@example.com" }))).status).toBe(410);

    findBySlug.mockResolvedValueOnce(makeShare({ mode: "public" }));
    expect((await callRoute(postRequest({ email: "a@example.com" }))).status).toBe(400);
  });

  it("rejects invalid email payloads with 400", async () => {
    const response = await callRoute(postRequest({ email: "not-an-email" }));
    expect(response.status).toBe(400);
    expect(rotateRecipientTokenByEmail).not.toHaveBeenCalled();
  });

  it("returns manual delivery fallback without rotating tokens when SMTP is unset", async () => {
    isSmtpConfigured.mockReturnValue(false);

    const response = await callRoute(postRequest({ email: "guest@example.com" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      accepted: true,
      delivery: "manual",
      message: expect.stringMatching(/not enabled/i),
    });
    expect(rotateRecipientTokenByEmail).not.toHaveBeenCalled();
    expect(enqueueSendMagicLink).not.toHaveBeenCalled();
  });

  it("rotates token and enqueues email for known recipient, returning identical body for unknown email", async () => {
    rotateRecipientTokenByEmail.mockResolvedValueOnce({
      id: "recipient-1",
      email: "known@example.com",
    });
    rotateRecipientTokenByEmail.mockResolvedValueOnce(null);

    const knownResponse = await callRoute(postRequest({ email: "Known@Example.com" }));
    const unknownResponse = await callRoute(postRequest({ email: "unknown@example.com" }));

    expect(knownResponse.status).toBe(200);
    expect(unknownResponse.status).toBe(200);
    const knownBody = await knownResponse.json();
    const unknownBody = await unknownResponse.json();
    expect(knownBody).toEqual(unknownBody);
    expect(knownBody).toMatchObject({ accepted: true, delivery: "email" });

    expect(rotateRecipientTokenByEmail).toHaveBeenNthCalledWith(
      1,
      "20000000-0000-4000-8000-000000000003",
      "known@example.com",
      expect.stringMatching(/^[0-9a-f]{64}$/),
      expect.any(Date),
    );
    expect(enqueueSendMagicLink).toHaveBeenCalledTimes(1);
    expect(enqueueSendMagicLink).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "known@example.com",
        url: expect.stringMatching(/^https:\/\/gallery\.test\/s\/magic-share\?token=/),
        albumTitle: "Harbour Light",
        photographerName: "Nadia",
        accent: "#2e6bc4",
        shareId: "20000000-0000-4000-8000-000000000003",
        recipientId: "recipient-1",
      }),
    );
  });

  it("rate-limits repeated requests per email and per IP without enumerating", async () => {
    rotateRecipientTokenByEmail.mockResolvedValue(null);

    // 3 requests per email from distinct IPs succeed; 4th is rate-limited with 429.
    const emailStatuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await callRoute(postRequest({ email: "burst@example.com" }));
      emailStatuses.push(res.status);
    }
    expect(emailStatuses).toEqual([200, 200, 200, 429]);

    // 5 requests from the same IP across distinct emails succeed; 6th is rate-limited with 429.
    const ipStatuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await callRoute(postRequest({ email: `user${i}@example.com` }, "203.0.113.99"));
      ipStatuses.push(res.status);
    }
    expect(ipStatuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("does not fail or reveal membership if enqueueSendMagicLink rejects", async () => {
    rotateRecipientTokenByEmail.mockResolvedValueOnce({
      id: "recipient-1",
      email: "queue-err@example.com",
    });
    enqueueSendMagicLink.mockRejectedValueOnce(
      new Error("pg-boss error for https://gallery.test/s/magic-share?token=secret-tok"),
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await callRoute(postRequest({ email: "queue-err@example.com" }));
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ accepted: true, delivery: "email" });

      const logged = errorSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).not.toContain("secret-tok");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
