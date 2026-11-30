import type { CSSProperties, ReactNode } from "react";

import { toBrandCssVars } from "@/contracts/branding";
import { BrandMark } from "@/components/brand-mark";

import "./client-gate-dialog.css";

export const SHARE_GATE_HELPER_NOTE =
  "Link expired or revoked? Ask the photographer for a new one.";

export interface ShareGateChromeProps {
  brandTitle: string;
  brandLogo?: string | null;
  brandAccent?: string | null;
  footerEnabled?: boolean;
  children?: ReactNode;
}

export function ShareGateChrome({
  brandTitle,
  brandLogo = null,
  brandAccent = null,
  footerEnabled = true,
  children,
}: ShareGateChromeProps) {
  const brandStyle = toBrandCssVars(brandAccent) as CSSProperties | undefined;

  return (
    <main className="folio-frame share-gate-shell" style={brandStyle}>
      <header className="share-gate-bar">
        <div className="share-gate-bar-inner">
          <div className="share-gate-brand" aria-label={brandTitle}>
            <BrandMark title={brandTitle} logo={brandLogo} />
            <span className="share-gate-brand-name">{brandTitle}</span>
          </div>
          <span className="share-gate-bar-label">Private client gallery</span>
        </div>
      </header>

      <div className="share-gate-main">{children}</div>

      {footerEnabled && (
        <footer className="share-gate-footer">
          <span>Powered by Potokuadrat</span>
        </footer>
      )}
    </main>
  );
}

export function ShareUnavailablePanel() {
  return (
    <section className="share-gate-card" aria-labelledby="share-gate-heading">
      <div className="share-gate-state-head">
        <svg
          className="share-gate-state-icon"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 6.25v4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="10" cy="13.75" r="0.95" fill="currentColor" />
        </svg>
        <p className="share-gate-eyebrow">Gallery unavailable</p>
      </div>
      <h1 id="share-gate-heading" className="share-gate-title">
        This folio is not available
      </h1>
      <p className="share-gate-lede">
        This share link does not exist, has been revoked, or the album is still being prepared.
      </p>
      <p className="share-gate-helper">{SHARE_GATE_HELPER_NOTE}</p>
    </section>
  );
}
