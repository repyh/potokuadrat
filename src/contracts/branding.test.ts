import { describe, expect, it } from "vitest";

import {
  ACCENT_PRESETS,
  BRAND_INK_HEX,
  BRAND_PAPER_HEX,
  LOCAL_BRANDING_LOGO_PATTERN,
  LOCAL_BRANDING_LOGO_PREFIX,
  MIN_ACCENT_CONTRAST,
  checkAccentContrast,
  isLocalBrandingLogoPath,
} from "./branding";

describe("ACCENT_PRESETS", () => {
  it("provides all ten wireframe presets with unique six-digit hex colors", () => {
    expect(ACCENT_PRESETS.map((preset) => preset.label)).toEqual([
      "Lime",
      "Amber",
      "Tangerine",
      "Coral",
      "Rose",
      "Violet",
      "Azure",
      "Teal",
      "Ink",
      "Paper",
    ]);

    const seen = new Set<string>();
    for (const preset of ACCENT_PRESETS) {
      expect(preset.hex).toMatch(/^#[0-9a-f]{6}$/i);
      const normalized = preset.hex.toLowerCase();
      expect(seen.has(normalized), preset.label).toBe(false);
      seen.add(normalized);
    }
  });

  it("keeps every preset readable at WCAG AA contrast against ink or paper", () => {
    for (const preset of ACCENT_PRESETS) {
      const check = checkAccentContrast(preset.hex);
      expect(check.valid, preset.label).toBe(true);
      expect(check.passes, preset.label).toBe(true);
      expect(check.bestContrast, preset.label).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST);

      if (check.recommendedForeground === BRAND_PAPER_HEX) {
        expect(check.contrastWithPaper, `${preset.label} vs paper`).toBeGreaterThanOrEqual(
          MIN_ACCENT_CONTRAST,
        );
        expect(check.contrastWithWhite, `${preset.label} vs white`).toBeGreaterThanOrEqual(
          MIN_ACCENT_CONTRAST,
        );
      } else {
        expect(check.contrastWithInk, `${preset.label} vs ink`).toBeGreaterThanOrEqual(
          MIN_ACCENT_CONTRAST,
        );
      }
    }
  });
});

describe("checkAccentContrast", () => {
  it("selects ink foreground for light accents and paper foreground for dark accents", () => {
    const lime = checkAccentContrast("#d9ef63");
    expect(lime.valid).toBe(true);
    expect(lime.passes).toBe(true);
    expect(lime.recommendedForeground).toBe(BRAND_INK_HEX);

    const ink = checkAccentContrast("#183c34");
    expect(ink.valid).toBe(true);
    expect(ink.passes).toBe(true);
    expect(ink.recommendedForeground).toBe(BRAND_PAPER_HEX);
    expect(ink.contrastWithPaper).toBeGreaterThan(10);
    expect(ink.contrastWithWhite).toBeGreaterThan(10);
  });

  it("rejects mid-tone hex colors that fail 4.5:1 against both ink and paper", () => {
    for (const lowContrast of ["#888888", "#7d8a82", "#8a63d2", "#e4574c"]) {
      const check = checkAccentContrast(lowContrast);
      expect(check.valid, lowContrast).toBe(true);
      expect(check.passes, lowContrast).toBe(false);
    }
  });

  it("rejects malformed hex values", () => {
    for (const malformed of ["", "lime", "#fff", "#12345g", "d9ef63"]) {
      const check = checkAccentContrast(malformed);
      expect(check.valid, malformed).toBe(false);
      expect(check.passes, malformed).toBe(false);
    }
  });
});

describe("isLocalBrandingLogoPath", () => {
  it("accepts uploaded local png, jpg, and webp paths", () => {
    expect(LOCAL_BRANDING_LOGO_PREFIX).toBe("/api/branding/logo/");
    expect(
      isLocalBrandingLogoPath("/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png"),
    ).toBe(true);
    expect(isLocalBrandingLogoPath("/api/branding/logo/abc123-def.jpg")).toBe(true);
    expect(isLocalBrandingLogoPath("/api/branding/logo/abc123-def.WEBP")).toBe(true);
    expect(
      LOCAL_BRANDING_LOGO_PATTERN.test(
        "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.webp",
      ),
    ).toBe(true);
  });

  it("rejects external URLs, traversal, SVG, and arbitrary paths", () => {
    for (const value of [
      "",
      "https://example.com/logo.png",
      "http://example.com/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png",
      "//cdn.example.com/logo.png",
      "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.svg",
      "/api/branding/logo/../secret.png",
      "/api/branding/logo/nested/file.png",
      "/other/path/logo.png",
      "data:image/png;base64,iVBORw0KGgo=",
    ]) {
      expect(isLocalBrandingLogoPath(value), value).toBe(false);
    }
  });
});
