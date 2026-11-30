import { describe, expect, it } from "vitest";

import {
  ACCENT_PRESETS,
  BRAND_INK_HEX,
  BRAND_PAPER_HEX,
  HEX_COLOR_PATTERN,
  LOCAL_BRANDING_LOGO_PATTERN,
  LOCAL_BRANDING_LOGO_PREFIX,
  MIN_ACCENT_CONTRAST,
  checkAccentContrast,
  contrastRatio,
  deriveBrandPalette,
  isLocalBrandingLogoPath,
  toBrandCssVars,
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

describe("deriveBrandPalette", () => {
  it("derives valid, legible OKLCH palettes for all ten ACCENT_PRESETS", () => {
    for (const preset of ACCENT_PRESETS) {
      const palette = deriveBrandPalette(preset.hex);
      expect(palette, preset.label).not.toBeNull();
      if (!palette) continue;

      for (const value of Object.values(palette)) {
        expect(value, preset.label).toMatch(HEX_COLOR_PATTERN);
      }

      expect(palette.surface).toBe(palette.paper);
      expect(palette.rule).toBe(palette.line);
      expect(palette.success).toBe(palette.ink);
      expect(palette.successSurface).toBe(palette.ground);

      // Ink on paper reaches AAA (>= 7:1); quiet on paper & ground passes AA (>= 4.5:1)
      expect(contrastRatio(palette.ink, palette.paper), `${preset.label} ink/paper`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(palette.quiet, palette.paper), `${preset.label} quiet/paper`).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST);
      expect(contrastRatio(palette.quiet, palette.ground), `${preset.label} quiet/ground`).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST);
      expect(contrastRatio(palette.accent, palette.accentInk), `${preset.label} cta`).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST);
    }
  });

  it("shifts core ink away from green when non-green accents (e.g. Azure or Coral) are chosen", () => {
    const azure = deriveBrandPalette("#2e6bc4");
    const coral = deriveBrandPalette("#c43e34");
    const lime = deriveBrandPalette("#d9ef63");

    expect(azure).not.toBeNull();
    expect(coral).not.toBeNull();
    expect(lime).not.toBeNull();
    expect(azure?.ink).not.toBe(BRAND_INK_HEX);
    expect(coral?.ink).not.toBe(BRAND_INK_HEX);
    expect(lime?.ink).not.toBe(BRAND_INK_HEX);
    expect(azure?.ground).not.toBe(coral?.ground);

    // Dark accents pick light paper CTA text; light accents pick dark ink CTA text
    expect(azure?.accentInk).toBe(azure?.paper);
    expect(coral?.accentInk).toBe(coral?.paper);
    expect(lime?.accentInk).toBe(lime?.ink);
  });

  it("adds a subtle hairline border for Paper preset (#f1f1ea) and keeps grayscale accents neutral", () => {
    const paperPreset = deriveBrandPalette("#f1f1ea");
    expect(paperPreset?.accentBorder).toBe(paperPreset?.line);

    const gray = deriveBrandPalette("#555555");
    expect(gray).not.toBeNull();
    expect(contrastRatio(gray!.ink, gray!.paper)).toBeGreaterThanOrEqual(7);
  });

  it("returns null for malformed hex strings", () => {
    for (const bad of ["", "#fff", "blue", "#12345z"]) {
      expect(deriveBrandPalette(bad)).toBeNull();
    }
  });
});

describe("toBrandCssVars", () => {
  it("maps derived tokens to --brand-* CSS custom properties", () => {
    const vars = toBrandCssVars("#6F47BC");
    expect(vars).toBeDefined();
    expect(vars?.["--brand-accent"]).toBe("#6f47bc");
    expect(vars?.["--brand-ink"]).toMatch(HEX_COLOR_PATTERN);
    expect(vars?.["--brand-ground"]).toMatch(HEX_COLOR_PATTERN);
    expect(vars?.["--brand-surface"]).toMatch(HEX_COLOR_PATTERN);
    expect(vars?.["--brand-accent-ink"]).toBe(vars?.["--brand-surface"]);
  });

  it("returns undefined when accent is null, undefined, or invalid", () => {
    expect(toBrandCssVars(null)).toBeUndefined();
    expect(toBrandCssVars(undefined)).toBeUndefined();
    expect(toBrandCssVars("not-a-hex")).toBeUndefined();
  });
});
