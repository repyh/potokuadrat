import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

vi.mock("@/server/organizations/brand", () => ({
  getOrganizationBrand: async () => ({
    name: "Atelier",
    title: "Atelier Kusuma",
    logo: "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png",
    accent: null,
  }),
  organizationBrandTitle: (brand: { name?: string; title?: string | null } | null) =>
    brand?.title?.trim() || brand?.name?.trim() || "Potokuadrat",
}));

import ShareNotFound from "@/app/s/[slug]/not-found";

import {
  buildMagicSentCopy,
  extractMagicToken,
  formatRateLimitError,
  parseRetryAfterSeconds,
  requestMagicLink,
  validateMagicRequestEmail,
} from "./magic-link-gate";
import { MagicLinkSentPanel, ShareAccessGate } from "./share-access-gate";
import { SHARE_GATE_HELPER_NOTE, ShareGateChrome } from "./share-gate-chrome";

describe("ShareGateChrome (C1 header/footer)", () => {
  it("renders dark brand bar, Private client gallery label, optional footer, and zero links to /", () => {
    const withFooter = renderToStaticMarkup(
      createElement(
        ShareGateChrome,
        {
          brandTitle: "Studio Aurora",
          brandLogo: null,
          brandAccent: "#d9ef63",
          footerEnabled: true,
        },
        createElement("div", null, "Gate body"),
      ),
    );

    expect(withFooter).toContain("Studio Aurora");
    expect(withFooter).toContain("Private client gallery");
    expect(withFooter).toContain("Powered by Potokuadrat");
    expect(withFooter).not.toContain('href="/"');
    expect(withFooter).not.toContain("/login");

    const withoutFooter = renderToStaticMarkup(
      createElement(
        ShareGateChrome,
        {
          brandTitle: "Studio Aurora",
          footerEnabled: false,
        },
        createElement("div", null, "Gate body"),
      ),
    );

    expect(withoutFooter).not.toContain("Powered by Potokuadrat");
    expect(withoutFooter).not.toContain("--brand-accent:");
    expect(withFooter).toContain("--brand-accent:#d9ef63");
    expect(withFooter).toContain("--brand-ink:");
    expect(withFooter).toContain("--brand-ground:");
    expect(withFooter).toContain("--brand-surface:");
    expect(withFooter).toContain("--brand-accent-ink:");
  });
});

describe("ShareAccessGate (C1 & C6 states)", () => {
  it("renders C1 password gate with PRIVATE GALLERY eyebrow, album title, and helper note", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareAccessGate, {
        slug: "seed-password",
        access: "password_required",
        preview: {
          title: "Seed Gallery",
          branding: null,
          photographerName: "Elena Vance",
          footerEnabled: true,
        },
      }),
    );

    expect(markup).toContain("PRIVATE GALLERY");
    expect(markup).toContain("Seed Gallery");
    expect(markup).toContain("Unlock album");
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
  });

  it("renders C1 magic-link email request form by default with secondary token disclosure", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareAccessGate, {
        slug: "seed-magic",
        access: "magic_link_required",
        preview: {
          title: "Seed Gallery",
          branding: null,
          photographerName: "Elena Vance",
          footerEnabled: true,
        },
      }),
    );

    expect(markup).toContain("PRIVATE GALLERY");
    expect(markup).toContain("Seed Gallery");
    expect(markup).toContain("Enter your invited email address");
    expect(markup).toContain("Send sign-in link");
    expect(markup).toContain("Have a token or link already? Paste access token");
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
  });

  it("renders C1 magic-link gate preserving initialToken and manual token input", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareAccessGate, {
        slug: "seed-magic",
        access: "magic_link_required",
        initialToken: "token-1234567890",
        preview: {
          title: "Seed Gallery",
          branding: null,
          photographerName: null,
          footerEnabled: true,
        },
      }),
    );

    expect(markup).toContain("PRIVATE GALLERY");
    expect(markup).toContain("Seed Gallery");
    expect(markup).toContain("Paste invitation token");
    expect(markup).toContain("token-1234567890");
    expect(markup).toContain("Open folio");
    expect(markup).toContain("Need a new link? Request one by email");
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
  });

  it("renders C6 magic_link_sent for email delivery, manual delivery, and 429 cooldown", () => {
    const emailMarkup = renderToStaticMarkup(
      createElement(MagicLinkSentPanel, {
        sent: {
          email: "guest@example.com",
          delivery: "email",
          message: "If that email is on the guest list, a fresh sign-in link is on its way.",
          resendCount: 1,
        },
        resending: false,
        cooldownSeconds: 0,
        resendError: null,
        onResend: vi.fn(),
        onTryDifferentEmail: vi.fn(),
        onPasteToken: vi.fn(),
      }),
    );

    expect(emailMarkup).toContain("Magic link sent");
    expect(emailMarkup).toContain("guest@example.com");
    expect(emailMarkup).toContain(
      "If that email is on the guest list, a fresh sign-in link is on its way.",
    );
    expect(emailMarkup).toContain("Another sign-in link request has been submitted.");
    expect(emailMarkup).toContain("Resend link");
    expect(emailMarkup).toContain("Try a different email");
    expect(emailMarkup).toContain("Paste token instead");
    expect(emailMarkup).not.toContain('href="/"');

    const manualMarkup = renderToStaticMarkup(
      createElement(MagicLinkSentPanel, {
        sent: {
          email: "guest@example.com",
          delivery: "manual",
          message:
            "Email delivery is not enabled on this server. Ask the photographer for your personal link.",
          resendCount: 0,
        },
        resending: false,
        cooldownSeconds: 0,
        resendError: null,
        onResend: vi.fn(),
        onTryDifferentEmail: vi.fn(),
        onPasteToken: vi.fn(),
      }),
    );

    expect(manualMarkup).toContain("Manual link delivery");
    expect(manualMarkup).toContain("Ask for your personal link");
    expect(manualMarkup).toContain("guest@example.com");
    expect(manualMarkup).toContain("Ask the photographer for your personal link.");
    expect(manualMarkup).toContain("Resend link");
    expect(manualMarkup).toContain("Try a different email");
    expect(manualMarkup).toContain("Paste token instead");

    const throttledMarkup = renderToStaticMarkup(
      createElement(MagicLinkSentPanel, {
        sent: {
          email: "guest@example.com",
          delivery: "email",
          message: "If that email is on the guest list, a fresh sign-in link is on its way.",
          resendCount: 0,
        },
        resending: false,
        cooldownSeconds: 42,
        resendError: "Too many requests. Try again in 42 seconds.",
        onResend: vi.fn(),
        onTryDifferentEmail: vi.fn(),
        onPasteToken: vi.fn(),
      }),
    );

    expect(throttledMarkup).toContain("Too many requests. Try again in 42 seconds.");
    expect(throttledMarkup).toContain("Resend link (42s)");
    expect(throttledMarkup).toContain("disabled");
  });

  it("renders expired and unavailable gates without leaking links to /", () => {
    const expired = renderToStaticMarkup(
      createElement(ShareAccessGate, {
        slug: "seed-expired",
        access: "expired",
        preview: {
          title: "Seed Gallery",
          branding: null,
          photographerName: null,
          footerEnabled: true,
        },
      }),
    );

    expect(expired).toContain("Link expired");
    expect(expired).toContain("Seed Gallery has expired");
    expect(expired).toContain(SHARE_GATE_HELPER_NOTE);
    expect(expired).not.toContain('href="/"');

    const unavailable = renderToStaticMarkup(
      createElement(ShareAccessGate, {
        slug: "missing",
        access: "unavailable",
      }),
    );

    expect(unavailable).toContain("Gallery unavailable");
    expect(unavailable).toContain("This folio is not available");
    expect(unavailable).toContain(SHARE_GATE_HELPER_NOTE);
    expect(unavailable).not.toContain('href="/"');
  });
});

describe("ShareNotFound (C6 404 page)", () => {
  it("renders the C6 unavailable panel inside client chrome with zero links to /", async () => {
    const markup = renderToStaticMarkup(await ShareNotFound());

    expect(markup).toContain("Private client gallery");
    expect(markup).toContain("Atelier Kusuma");
    expect(markup).toContain(
      'src="/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png"',
    );
    expect(markup).not.toContain("Potokuadrat");
    expect(markup).toContain("Gallery unavailable");
    expect(markup).toContain("This folio is not available");
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("/login");
  });
});

describe("magic-link-gate helpers (C6 request & resend)", () => {
  it("validates and normalizes invited email addresses", () => {
    expect(validateMagicRequestEmail("  Guest@Example.COM ")).toEqual({
      ok: true,
      email: "guest@example.com",
    });
    expect(validateMagicRequestEmail("")).toEqual({
      ok: false,
      error: "Enter your invited email address.",
    });
    expect(validateMagicRequestEmail("not-an-email")).toEqual({
      ok: false,
      error: "Enter a valid email address.",
    });
  });

  it("extracts tokens from raw values, query strings, and full invitation URLs", () => {
    expect(extractMagicToken("  raw-token-123456  ")).toBe("raw-token-123456");
    expect(extractMagicToken("https://gallery.test/s/harbour?token=url-token-987654")).toBe(
      "url-token-987654",
    );
    expect(extractMagicToken("?token=query-token-555555")).toBe("query-token-555555");
    expect(extractMagicToken("   ")).toBe("");
  });

  it("parses retry-after headers and formats rate-limit errors", () => {
    expect(parseRetryAfterSeconds("45")).toBe(45);
    expect(parseRetryAfterSeconds("99999")).toBe(3600);
    expect(parseRetryAfterSeconds("0")).toBeNull();
    expect(parseRetryAfterSeconds("invalid")).toBeNull();
    expect(parseRetryAfterSeconds(null)).toBeNull();

    expect(formatRateLimitError("Too many requests.", 1)).toBe(
      "Too many requests. Try again in 1 second.",
    );
    expect(formatRateLimitError("Too many requests.", 30)).toBe(
      "Too many requests. Try again in 30 seconds.",
    );
    expect(formatRateLimitError("Custom limit error.", null)).toBe("Custom limit error.");
  });

  it("posts to /api/share/:slug/magic/request and handles email, manual, 429, and failure responses", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accepted: true,
            delivery: "email",
            message: "If that email is on the guest list, a fresh sign-in link is on its way.",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accepted: true,
            delivery: "manual",
            message:
              "Email delivery is not enabled on this server. Ask the photographer for your personal link.",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Too many requests. Try again shortly." }), {
          status: 429,
          headers: {
            "content-type": "application/json",
            "retry-after": "60",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Share expired." }), {
          status: 410,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockRejectedValueOnce(new Error("network down"));

    const emailOutcome = await requestMagicLink("seed-magic", "guest@example.com", fetchMock);
    expect(emailOutcome).toEqual({
      ok: true,
      data: {
        accepted: true,
        delivery: "email",
        message: "If that email is on the guest list, a fresh sign-in link is on its way.",
      },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/share/seed-magic/magic/request", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "guest@example.com" }),
    });

    const manualOutcome = await requestMagicLink("seed-magic", "guest@example.com", fetchMock);
    expect(manualOutcome).toMatchObject({
      ok: true,
      data: { accepted: true, delivery: "manual" },
    });

    const rateLimitOutcome = await requestMagicLink("seed-magic", "guest@example.com", fetchMock);
    expect(rateLimitOutcome).toEqual({
      ok: false,
      error: "Too many requests. Try again in 60 seconds.",
      rateLimited: true,
      retryAfterSeconds: 60,
    });

    const expiredOutcome = await requestMagicLink("seed-magic", "guest@example.com", fetchMock);
    expect(expiredOutcome).toEqual({
      ok: false,
      error: "Share expired.",
      rateLimited: false,
      retryAfterSeconds: null,
    });

    const networkOutcome = await requestMagicLink("seed-magic", "guest@example.com", fetchMock);
    expect(networkOutcome).toEqual({
      ok: false,
      error: "Unable to reach the server right now. Please try again.",
      rateLimited: false,
      retryAfterSeconds: null,
    });
  });

  it("builds non-enumerating sent copy for both email and manual deliveries", () => {
    const emailCopy = buildMagicSentCopy({
      email: "guest@example.com",
      delivery: "email",
      message: "If that email is on the guest list, a fresh sign-in link is on its way.",
      resendCount: 0,
    });
    expect(emailCopy.title).toBe("Magic link sent");
    expect(emailCopy.emailLabel).toBe("Requested for");
    expect(emailCopy.description).toContain("If that email is on the guest list");

    const manualCopy = buildMagicSentCopy({
      email: "guest@example.com",
      delivery: "manual",
      message: "Email delivery is not enabled on this server.",
      resendCount: 0,
    });
    expect(manualCopy.title).toBe("Ask for your personal link");
    expect(manualCopy.secondaryNote).toContain("photographer will share your personal link");
  });
});
