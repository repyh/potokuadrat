"use client";

import type { CSSProperties } from "react";

import { deriveBrandPalette, toBrandCssVars } from "@/contracts/branding";

import "./album-share-parity.css";

export interface DerivedPaletteStripProps {
  accentHex: string;
}

export function DerivedPaletteStrip({ accentHex }: DerivedPaletteStripProps) {
  const palette = deriveBrandPalette(accentHex);
  if (!palette) {
    return null;
  }

  const brandStyle = toBrandCssVars(palette.accent) as CSSProperties | undefined;
  const swatches = [
    { label: "Ink", hex: palette.ink },
    { label: "Quiet", hex: palette.quiet },
    { label: "Line", hex: palette.line },
    { label: "Ground", hex: palette.ground },
    { label: "Paper", hex: palette.paper },
  ] as const;

  return (
    <div
      className="derived-palette-strip brand-theme"
      style={brandStyle}
      aria-label="Derived full theme palette"
    >
      <div className="derived-palette-swatches">
        {swatches.map((swatch) => (
          <span key={swatch.label} className="derived-palette-chip" title={`${swatch.label}: ${swatch.hex}`}>
            <span
              className="derived-palette-square"
              style={{ backgroundColor: swatch.hex }}
              aria-hidden="true"
            />
            <span>{swatch.label}</span>
          </span>
        ))}
      </div>
      <span className="derived-palette-cta-sample">Folio button</span>
    </div>
  );
}
