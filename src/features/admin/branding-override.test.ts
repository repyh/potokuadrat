import { describe, expect, it } from "vitest";

import { ACCENT_PRESETS } from "@/contracts/branding";

import {
  BRAND_INK_HEX,
  BRAND_SURFACE_HEX,
  contrastRatio,
  evaluateAccentContrast,
  formatBrandingLogoFilename,
  formatContrastRatio,
  MAX_BRANDING_LOGO_BYTES,
  validateAndBuildBrandingOverride,
  validateBrandingLogoFile,
} from "./branding-override";

describe("branding-override contrast checks (O7 & O14)", () => {
  it("passes WCAG AA contrast against either ink (#183c34) or paper (#f8f8f0) for every curated accent preset", () => {
    expect(ACCENT_PRESETS).toHaveLength(10);

    for (const preset of ACCENT_PRESETS) {
      const report = evaluateAccentContrast(preset.hex);
      expect(report, preset.label).not.toBeNull();
      expect(report?.passesInkAA || report?.passesSurfaceAA, preset.label).toBe(true);
      expect(report?.passesAA, preset.label).toBe(true);
      expect(report?.status, preset.label).toBe("pass");
      expect(
        Math.max(report?.inkRatio ?? 0, report?.surfaceRatio ?? 0),
        preset.label,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("passes dark accents that contrast on paper (#f8f8f0) and recommends paper foreground text", () => {
    const darkReport = evaluateAccentContrast("#1f2e28");
    expect(darkReport).not.toBeNull();
    expect(darkReport?.passesInkAA).toBe(false);
    expect(darkReport?.passesSurfaceAA).toBe(true);
    expect(darkReport?.passesAA).toBe(true);
    expect(darkReport?.recommendedForeground).toBe(BRAND_SURFACE_HEX);
    expect(darkReport?.status).toBe("pass");
    expect(darkReport?.message).toContain(BRAND_SURFACE_HEX);
  });

  it("flags mid-tone colors with low contrast against both ink and surface", () => {
    const midReport = evaluateAccentContrast("#7c877f");
    expect(midReport).not.toBeNull();
    expect(midReport?.passesInkAA).toBe(false);
    expect(midReport?.passesSurfaceAA).toBe(false);
    expect(midReport?.passesAA).toBe(false);
    expect(midReport?.status).toBe("fail");
  });

  it("returns null for malformed hex values and formats contrast ratios cleanly", () => {
    expect(evaluateAccentContrast("#fff")).toBeNull();
    expect(evaluateAccentContrast("not-a-hex")).toBeNull();
    expect(contrastRatio(BRAND_INK_HEX, BRAND_SURFACE_HEX)).toBeGreaterThan(10);
    expect(formatContrastRatio(9.64)).toBe("9.6:1");
  });
});

describe("branding-override upload-only logo validation (7B)", () => {
  it("validates allowed logo MIME types and 2 MB size cap", () => {
    expect(validateBrandingLogoFile({ type: "image/png", size: 120_000 })).toBeNull();
    expect(validateBrandingLogoFile({ type: "image/jpeg", size: 500_000 })).toBeNull();
    expect(
      validateBrandingLogoFile({ type: "image/webp", size: MAX_BRANDING_LOGO_BYTES }),
    ).toBeNull();

    expect(validateBrandingLogoFile({ type: "image/svg+xml", size: 1024 })).toMatch(
      /PNG, JPEG, or WebP/i,
    );
    expect(validateBrandingLogoFile({ type: "image/png", size: 0 })).toMatch(/2 MB/i);
    expect(
      validateBrandingLogoFile({
        type: "image/png",
        size: MAX_BRANDING_LOGO_BYTES + 1,
      }),
    ).toMatch(/2 MB/i);
  });

  it("accepts local uploaded logo paths and rejects external URLs", () => {
    const valid = validateAndBuildBrandingOverride({
      title: "  Atelier Kusuma  ",
      logo: " /api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png ",
      accent: " #d9ef63 ",
      welcomeMessage: "  Welcome to the gallery. ",
    });

    expect(valid).toEqual({
      ok: true,
      branding: {
        title: "Atelier Kusuma",
        logo: "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png",
        accent: "#d9ef63",
        welcomeMessage: "Welcome to the gallery.",
      },
    });

    const external = validateAndBuildBrandingOverride({
      title: "",
      logo: "https://example.com/logo.png",
      accent: "",
      welcomeMessage: "",
    });
    expect(external.ok).toBe(false);
    if (!external.ok) {
      expect(external.errors.logo).toBeDefined();
    }

    const empty = validateAndBuildBrandingOverride({
      title: " ",
      logo: " ",
      accent: " ",
      welcomeMessage: " ",
    });
    expect(empty).toEqual({ ok: true, branding: null });
  });

  it("extracts the uploaded filename for display", () => {
    expect(
      formatBrandingLogoFilename(
        "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.webp",
      ),
    ).toBe("550e8400-e29b-41d4-a716-446655440000.webp");
  });
});
