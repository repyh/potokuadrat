import type { CSSProperties } from "react";
import { connection } from "next/server";

import { toBrandCssVars } from "@/contracts/branding";
import { Skeleton } from "@/components/ui";
import { ShareGridSkeleton } from "@/features/share/share-grid-skeleton";
import { getOrganizationBrand } from "@/server/organizations/brand";

import "@/features/share/share-gallery-wireframe.css";

export const instant = false;

export default async function ShareLoading() {
  // The loaded folio paints its accent-derived palette inline; the loading
  // boundary has no route params, so it inherits the organization accent to
  // avoid falling back to the default green palette for a differently themed
  // studio.
  await connection();
  const brand = await getOrganizationBrand();
  const brandStyle = toBrandCssVars(brand?.accent ?? null) as CSSProperties | undefined;

  return (
    <main
      className="folio-frame share-c2-frame"
      style={brandStyle}
      aria-busy="true"
      aria-label="Loading folio"
    >
      <div className="share-c2-shell">
        <header className="share-topbar">
          <div className="share-topbar-inner">
            <div className="share-topbar-left">
              <div className="share-topbar-brand-row">
                <span
                  className="ui-skeleton-bar is-on-ink"
                  style={{ width: "28px", height: "28px", flex: "0 0 auto" }}
                />
                <div className="share-topbar-title-group" style={{ gap: "6px" }}>
                  <span
                    className="ui-skeleton-bar is-on-ink"
                    style={{ width: "6rem", height: "10px" }}
                  />
                  <span
                    className="ui-skeleton-bar is-on-ink"
                    style={{ width: "11rem", height: "20px" }}
                  />
                </div>
              </div>

              <span className="share-topbar-divider" aria-hidden="true" />

              <div className="share-topbar-meta" style={{ gap: "6px" }}>
                <span
                  className="ui-skeleton-bar is-on-ink"
                  style={{ width: "7rem", height: "12px" }}
                />
                <span
                  className="ui-skeleton-bar is-on-ink"
                  style={{ width: "8rem", height: "11px" }}
                />
              </div>
            </div>

            <div className="share-topbar-right" aria-hidden="true">
              <div className="share-topbar-nav">
                {["4.2rem", "5.2rem", "5rem"].map((width) => (
                  <span
                    key={width}
                    className="ui-skeleton-bar is-on-ink"
                    style={{ width, height: "14px" }}
                  />
                ))}
              </div>
              <span
                className="ui-skeleton-bar is-on-ink"
                style={{ width: "6.8rem", height: "36px" }}
              />
            </div>
          </div>
        </header>

        <div className="share-c2-page">
          <header className="share-gallery-header">
            <div className="share-gallery-heading-group" style={{ gap: "8px" }}>
              <div style={{ width: "7rem" }}>
                <Skeleton lines={1} height="10px" />
              </div>
              <div style={{ width: "18rem", maxWidth: "100%" }}>
                <Skeleton lines={1} height="clamp(28px, 3.2vw, 34px)" />
              </div>
              <div style={{ width: "12rem", maxWidth: "100%" }}>
                <Skeleton lines={1} height="12px" />
              </div>
            </div>

            <div className="share-gallery-actions" aria-hidden="true">
              <span
                className="ui-skeleton-bar"
                style={{ width: "4.8rem", height: "36px" }}
              />
              <span
                className="ui-skeleton-bar"
                style={{ width: "8.8rem", height: "36px" }}
              />
            </div>
          </header>

          <div className="share-toolbar share-c2-toolbar">
            <div className="share-filter-row" aria-hidden="true">
              {["3.2rem", "5.8rem", "5.4rem", "4.8rem"].map((width) => (
                <span
                  key={width}
                  className="ui-skeleton-bar"
                  style={{ width, height: "32px" }}
                />
              ))}
            </div>
            <div
              className="share-toolbar-count"
              aria-hidden="true"
              style={{ width: "7rem" }}
            >
              <Skeleton lines={1} height="12px" />
            </div>
          </div>

          <ShareGridSkeleton label="Loading photographs" />
        </div>
      </div>
    </main>
  );
}
