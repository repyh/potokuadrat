import {
  isLocalBrandingLogoPath,
  type BrandingOverride,
} from "@/contracts/branding";

export const BRAND_INK_HEX = "#183c34";
export const BRAND_SURFACE_HEX = "#f8f8f0";
export const DEFAULT_BRAND_ACCENT_HEX = "#d9ef63";
export const WCAG_AA_CONTRAST_RATIO = 4.5;

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const MAX_BRANDING_LOGO_BYTES = 2 * 1024 * 1024;
export const ALLOWED_BRANDING_LOGO_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export interface AccentContrastReport {
  hex: string;
  inkRatio: number;
  surfaceRatio: number;
  passesInkAA: boolean;
  passesSurfaceAA: boolean;
  status: "pass" | "warn" | "fail";
  message: string;
}

export interface BrandingDraftValues {
  title: string;
  logo: string;
  accent: string;
  welcomeMessage: string;
}

export interface BrandingValidationErrors {
  title?: string;
  logo?: string;
  accent?: string;
  welcomeMessage?: string;
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_PATTERN.test(value.trim());
}

export function relativeLuminance(hex: string): number {
  const value = hex.trim().replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const [lighter, darker] = lumA > lumB ? [lumA, lumB] : [lumB, lumA];
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatContrastRatio(ratio: number): string {
  return `${ratio.toFixed(1)}:1`;
}

export function evaluateAccentContrast(rawHex: string): AccentContrastReport | null {
  const trimmed = rawHex.trim();
  if (!isValidHexColor(trimmed)) {
    return null;
  }

  const hex = trimmed.toLowerCase();
  const inkRatio = contrastRatio(hex, BRAND_INK_HEX);
  const surfaceRatio = contrastRatio(hex, BRAND_SURFACE_HEX);
  const passesInkAA = inkRatio >= WCAG_AA_CONTRAST_RATIO;
  const passesSurfaceAA = surfaceRatio >= WCAG_AA_CONTRAST_RATIO;

  if (passesInkAA) {
    return {
      hex,
      inkRatio,
      surfaceRatio,
      passesInkAA,
      passesSurfaceAA,
      status: "pass",
      message: "Primary button text in ink (#183c34) meets WCAG AA contrast (4.5:1+).",
    };
  }

  if (passesSurfaceAA) {
    return {
      hex,
      inkRatio,
      surfaceRatio,
      passesInkAA,
      passesSurfaceAA,
      status: "warn",
      message:
        "Contrast against ink (#183c34) is below 4.5:1 — dark accents reduce button label legibility. Pick a lighter tone for ink buttons.",
    };
  }

  return {
    hex,
    inkRatio,
    surfaceRatio,
    passesInkAA,
    passesSurfaceAA,
    status: "fail",
    message:
      "Low contrast against both ink (#183c34) and surface (#f8f8f0). Choose a lighter preset or a higher-contrast hex value.",
  };
}

export function validateBrandingLogoFile(file: {
  type: string;
  size: number;
}): string | null {
  if (
    !ALLOWED_BRANDING_LOGO_TYPES.includes(
      file.type as (typeof ALLOWED_BRANDING_LOGO_TYPES)[number],
    )
  ) {
    return "Use a PNG, JPEG, or WebP logo file.";
  }
  if (file.size <= 0 || file.size > MAX_BRANDING_LOGO_BYTES) {
    return "Keep logo images at or under 2 MB.";
  }
  return null;
}

export function formatBrandingLogoFilename(path: string): string {
  const trimmed = path.trim();
  const segments = trimmed.split("/");
  return segments[segments.length - 1] || trimmed;
}

/**
 * Validates share-level branding override fields and constructs a clean `BrandingOverride`
 * payload (or `null` when all overrides are blank). Enforces upload-only local logo paths.
 */
export function validateAndBuildBrandingOverride(
  draft: BrandingDraftValues,
):
  | { ok: true; branding: BrandingOverride | null }
  | { ok: false; errors: BrandingValidationErrors } {
  const errors: BrandingValidationErrors = {};
  const title = draft.title.trim();
  const logo = draft.logo.trim();
  const accent = draft.accent.trim();
  const welcomeMessage = draft.welcomeMessage.trim();

  if (title.length > 120) {
    errors.title = "Keep the title under 120 characters.";
  }
  if (logo && !isLocalBrandingLogoPath(logo)) {
    errors.logo =
      "Upload a local PNG, JPEG, or WebP logo image or clear the override. External URLs are not allowed.";
  }
  if (accent && !isValidHexColor(accent)) {
    errors.accent = "Use a six-digit hex color like #d9ef63.";
  }
  if (welcomeMessage.length > 500) {
    errors.welcomeMessage = "Keep the welcome note under 500 characters.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const branding: BrandingOverride = {};
  if (title) {
    branding.title = title;
  }
  if (logo) {
    branding.logo = logo;
  }
  if (accent) {
    branding.accent = accent;
  }
  if (welcomeMessage) {
    branding.welcomeMessage = welcomeMessage;
  }

  return {
    ok: true,
    branding: Object.keys(branding).length > 0 ? branding : null,
  };
}
