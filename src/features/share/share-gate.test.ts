import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

import ShareNotFound from "@/app/s/[slug]/not-found";

import { ShareAccessGate } from "./share-access-gate";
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
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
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
  it("renders the C6 unavailable panel inside client chrome with zero links to /", () => {
    const markup = renderToStaticMarkup(createElement(ShareNotFound));

    expect(markup).toContain("Private client gallery");
    expect(markup).toContain("Gallery unavailable");
    expect(markup).toContain("This folio is not available");
    expect(markup).toContain(SHARE_GATE_HELPER_NOTE);
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("/login");
  });
});
