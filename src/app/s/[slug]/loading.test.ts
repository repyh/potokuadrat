import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/organizations/brand", () => ({
  getOrganizationBrand: async () => ({
    name: "Atelier",
    title: "Atelier Kusuma",
    logo: null,
    accent: "#2e6bc4",
  }),
}));

import ShareLoading from "./loading";

describe("guest folio loading boundary", () => {
  let markup = "";

  beforeAll(async () => {
    markup = renderToStaticMarkup(await ShareLoading());
  });

  it("inherits the organization accent palette while the folio loads", () => {
    expect(markup).toContain("--brand-accent:#2e6bc4");
  });

  it("matches the C2 dark top navbar and gallery toolbar chrome", () => {
    expect(markup).toContain("share-c2-frame");
    expect(markup).toContain("share-topbar");
    expect(markup).toContain("share-topbar-brand-row");
    expect(markup).toContain("share-gallery-actions");
    expect(markup).toContain("share-filter-row");
    expect(markup).toContain("share-toolbar-count");
    expect(markup).not.toContain("site-navbar");
    expect(markup).not.toContain("share-spine");
  });

  it("sizes the gallery heading like the C2 display title", () => {
    expect(markup).toContain("clamp(28px, 3.2vw, 34px)");
  });

  it("uses varied tile aspect ratios instead of one fixed height", () => {
    const tiles = markup.match(/share-tile share-tile-skeleton/g) ?? [];
    const ratios = [
      ...new Set(
        [...markup.matchAll(/aspect-ratio:([^;"]+)/g)].map((match) => match[1].trim()),
      ),
    ];

    expect(tiles).toHaveLength(12);
    expect(ratios.length).toBeGreaterThan(2);
  });
});
