import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/app/admin/albums/actions", () => ({
  listAlbumPhotosAction: vi.fn(),
}));

vi.mock("@/app/admin/shares/actions", () => ({
  createShareAction: vi.fn(),
}));

import {
  IssuedMagicLinksSection,
  MagicLinkSmtpNotice,
  NewShareForm,
  describeMagicLinkCreation,
  magicLinkStatusLabel,
} from "./new-share-form";

describe("NewShareForm SMTP awareness (O7)", () => {
  it("renders pre-create SMTP notice for enabled and manual configurations", () => {
    const enabledMarkup = renderToStaticMarkup(
      createElement(MagicLinkSmtpNotice, { smtpConfigured: true }),
    );
    expect(enabledMarkup).toContain("Magic links will be emailed automatically via SMTP");
    expect(enabledMarkup).toContain("is-enabled");

    const manualMarkup = renderToStaticMarkup(
      createElement(MagicLinkSmtpNotice, { smtpConfigured: false }),
    );
    expect(manualMarkup).toContain("SMTP not configured — copy &amp; share links manually");
    expect(manualMarkup).toContain("is-manual");
  });

  it("labels each issued magic link according to its emailed status", () => {
    expect(magicLinkStatusLabel({ emailed: true })).toBe("Emailed via SMTP");
    expect(magicLinkStatusLabel({ emailed: false })).toBe("Copy link — SMTP not configured");
    expect(magicLinkStatusLabel({})).toBe("Copy link — SMTP not configured");

    const markup = renderToStaticMarkup(
      createElement(IssuedMagicLinksSection, {
        links: [
          {
            recipientId: "r-1",
            email: "sent@example.com",
            url: "https://gallery.test/s/harbour?token=tok1",
            expiresAt: "2026-12-07T00:00:00.000Z",
            emailed: true,
          },
          {
            recipientId: "r-2",
            email: "manual@example.com",
            url: "https://gallery.test/s/harbour?token=tok2",
            expiresAt: "2026-12-07T00:00:00.000Z",
            emailed: false,
          },
          {
            recipientId: "r-3",
            email: "legacy@example.com",
            url: "https://gallery.test/s/harbour?token=tok3",
            expiresAt: "2026-12-07T00:00:00.000Z",
          },
        ],
        copiedKey: "r-2",
        onCopy: vi.fn(),
      }),
    );

    expect(markup).toContain("sent@example.com");
    expect(markup).toContain("Emailed via SMTP");
    expect(markup).toContain("manual@example.com");
    expect(markup).toContain("legacy@example.com");
    expect(markup).toContain("Copy link — SMTP not configured");
    expect(markup).toContain("Copied");
  });

  it("summarizes post-create delivery state for all emailed, mixed, and manual links", () => {
    expect(describeMagicLinkCreation([{ emailed: true }, { emailed: true }])).toContain(
      "emailed via SMTP",
    );
    expect(describeMagicLinkCreation([{ emailed: true }, { emailed: false }])).toContain(
      "Some recipient links were emailed via SMTP",
    );
    expect(describeMagicLinkCreation([{ emailed: false }, {}])).toContain(
      "Copy and share these one-time links manually",
    );
  });

  it("renders NewShareForm cleanly when smtpConfigured is omitted (defaults to false)", () => {
    const markup = renderToStaticMarkup(
      createElement(NewShareForm, {
        albums: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            title: "Harbour Light",
            slug: "harbour-light",
            photoCount: 12,
          },
        ],
        initialAlbumId: "11111111-1111-4111-8111-111111111111",
        orgDefaults: {
          name: "Studio Aurora",
          title: null,
          logo: null,
          accent: null,
          stripMetadata: true,
        },
        todayDate: "2026-11-30",
      }),
    );

    expect(markup).toContain("New share");
    expect(markup).toContain("Harbour Light (12 photos)");
    expect(markup).toContain("One-time magic link");
  });
});
