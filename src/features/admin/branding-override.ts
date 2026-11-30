import {
  BRAND_INK_HEX,
  BRAND_PAPER_HEX,
  HEX_COLOR_PATTERN,
  MIN_ACCENT_CONTRAST,
  checkAccentContrast,
  contrastRatio,
  isHexColor,
  isLocalBrandingLogoPath,
  relativeLuminance,
  type BrandingOverride,
} from "@/contracts/branding";

export {
  BRAND_INK_HEX,
  BRAND_PAPER_HEX,
  HEX_COLOR_PATTERN,
  MIN_ACCENT_CONTRAST,
  checkAccentContrast,
  contrastRatio,
  isHexColor,
  relativeLuminance,
};

export const BRAND_SURFACE_HEX = BRAND_PAPER_HEX;
export const DEFAULT_BRAND_ACCENT_HEX = "#d9ef63";
export const WCAG_AA_CONTRAST_RATIO = MIN_ACCENT_CONTRAST;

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
  passesAA: boolean;
  recommendedForeground: typeof BRAND_INK_HEX | typeof BRAND_PAPER_HEX;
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
  return isHexColor(value);
}

export function formatContrastRatio(ratio: number): string {
  return `${ratio.toFixed(1)}:1`;
}

export function evaluateAccentContrast(rawHex: string): AccentContrastReport | null {
  const check = checkAccentContrast(rawHex);
  if (!check.valid) {
    return null;
  }

  const hex = rawHex.trim().toLowerCase();
  const inkRatio = check.contrastWithInk;
  const surfaceRatio = check.contrastWithPaper;
  const passesInkAA = inkRatio >= WCAG_AA_CONTRAST_RATIO;
  const passesSurfaceAA = surfaceRatio >= WCAG_AA_CONTRAST_RATIO;

  if (passesInkAA) {
    return {
      hex,
      inkRatio,
      surfaceRatio,
      passesInkAA,
      passesSurfaceAA,
      passesAA: true,
      recommendedForeground: check.recommendedForeground,
      status: "pass",
      message: `Primary button text in ink (${BRAND_INK_HEX}) meets WCAG AA contrast (4.5:1+).`,
    };
  }

  if (passesSurfaceAA) {
    return {
      hex,
      inkRatio,
      surfaceRatio,
      passesInkAA,
      passesSurfaceAA,
      passesAA: true,
      recommendedForeground: check.recommendedForeground,
      status: "pass",
      message: `Dark accent meets WCAG AA contrast (4.5:1+) against paper (${BRAND_SURFACE_HEX}) — pair with paper foreground text.`,
    };
  }

  return {
    hex,
    inkRatio,
    surfaceRatio,
    passesInkAA,
    passesSurfaceAA,
    passesAA: false,
    recommendedForeground: check.recommendedForeground,
    status: "fail",
    message: `Low contrast against both ink (${BRAND_INK_HEX}) and surface (${BRAND_SURFACE_HEX}). Choose a curated preset or a higher-contrast hex value.`,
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
