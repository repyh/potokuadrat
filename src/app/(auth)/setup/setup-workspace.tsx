"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";

import { ACCENT_PRESETS, toBrandCssVars } from "@/contracts/branding";

import { SetupForm } from "./setup-form";

export interface SetupWorkspaceProps {
  bullets: readonly string[];
}

export function SetupWorkspace({ bullets }: SetupWorkspaceProps) {
  const [previewAccent, setPreviewAccent] = useState<string>(ACCENT_PRESETS[0].hex);
  const brandStyle = toBrandCssVars(previewAccent) as CSSProperties | undefined;

  return (
    <div className="setup-split brand-theme" style={brandStyle}>
      <aside className="setup-brand-panel" aria-label="About Potokuadrat">
        <div className="setup-brand-main">
          <Link href="/" className="setup-brand-mark" aria-label="Potokuadrat home">
            <span className="setup-logo-square" aria-hidden="true">
              P
            </span>
            <span className="setup-brand-wordmark">POTOKUADRAT</span>
          </Link>

          <p className="setup-brand-headline">Your Drive, dressed as a folio.</p>
          <p className="setup-brand-sub">
            One installation, one organization, no external service.
          </p>

          <ul className="setup-brand-bullets">
            {bullets.map((bullet) => (
              <li key={bullet} className="setup-brand-bullet">
                <span className="setup-bullet-dot" aria-hidden="true" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="setup-brand-foot">Self-hosted · AGPL-3.0</p>
      </aside>

      <section className="setup-form-panel" aria-labelledby="setup-heading">
        <div className="setup-form-wrap">
          <p className="setup-eyebrow">FIRST RUN</p>
          <h1 id="setup-heading" className="setup-heading">
            Set up the installation
          </h1>
          <p className="setup-lede">
            Creates the organization and its first admin. Runs once.
          </p>

          <SetupForm onAccentPreviewChange={setPreviewAccent} />

          <p className="setup-signin-note">
            Already set up? <Link href="/login">Sign in</Link>.
          </p>
        </div>
      </section>
    </div>
  );
}
