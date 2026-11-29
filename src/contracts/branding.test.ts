import { describe, expect, it } from "vitest";

import {
  ACCENT_PRESETS,
  LOCAL_BRANDING_LOGO_PATTERN,
  LOCAL_BRANDING_LOGO_PREFIX,
  isLocalBrandingLogoPath,
} from "./branding";

const INK = "#183c34";

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastWithInk(hex: string): number {
  const accent = luminance(hex);
  const ink = luminance(INK);
  const [lighter, darker] = accent > ink ? [accent, ink] : [ink, accent];
  return (lighter + 0.05) / (darker + 0.05);
}

describe("ACCENT_PRESETS", () => {
  it("keeps ink text on a primary button readable", () => {
    for (const preset of ACCENT_PRESETS) {
      expect(contrastWithInk(preset.hex), preset.label).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses six-digit hex colors", () => {
    for (const preset of ACCENT_PRESETS) {
      expect(preset.hex).toMatch(/^#[0-9a-f]{6}$/i);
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
