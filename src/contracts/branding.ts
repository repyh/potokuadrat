/**
 * Cross-boundary branding values. Organization rows use explicit columns; a share
 * stores an override object where a missing key falls back to album, then organization.
 */
export interface BrandingOverride {
  title?: string;
  /** Upload-only local path (`/api/branding/logo/...`), not an external URL. */
  logo?: string;
  accent?: string;
  welcomeMessage?: string;
}

export const LOCAL_BRANDING_LOGO_PREFIX = "/api/branding/logo/";

/**
 * Matches uploaded local branding logo paths served by `/api/branding/logo/[filename]`.
 * External URLs are intentionally disallowed.
 */
export const LOCAL_BRANDING_LOGO_PATTERN =
  /^\/api\/branding\/logo\/[0-9a-f-]+\.(png|jpg|webp)$/i;

/** Returns true when `value` is a valid upload-only local branding logo path. */
export function isLocalBrandingLogoPath(value: string): boolean {
  return LOCAL_BRANDING_LOGO_PATTERN.test(value);
}

export const BRAND_INK_HEX = "#183c34";
export const BRAND_PAPER_HEX = "#f8f8f0";
export const BRAND_WHITE_HEX = "#ffffff";
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
/** WCAG AA normal-text contrast ratio required for readable primary actions. */
export const MIN_ACCENT_CONTRAST = 4.5;

export interface AccentPreset {
  label: string;
  hex: string;
}

/**
 * Ten curated accents aligned with wireframe O1. Every preset passes >= 4.5:1
 * WCAG AA text contrast against either botanical ink (`#183c34`) or the paper
 * surface (`#f8f8f0` / `#ffffff`).
 */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { label: "Lime", hex: "#d9ef63" },
  { label: "Amber", hex: "#f2c14e" },
  { label: "Tangerine", hex: "#ef8b4b" },
  { label: "Coral", hex: "#c43e34" },
  { label: "Rose", hex: "#b83270" },
  { label: "Violet", hex: "#6f47bc" },
  { label: "Azure", hex: "#2e6bc4" },
  { label: "Teal", hex: "#35b39a" },
  { label: "Ink", hex: "#183c34" },
  { label: "Paper", hex: "#f1f1ea" },
] as const;

export interface AccentContrastCheck {
  valid: boolean;
  contrastWithInk: number;
  contrastWithPaper: number;
  contrastWithWhite: number;
  bestContrast: number;
  recommendedForeground: typeof BRAND_INK_HEX | typeof BRAND_PAPER_HEX;
  passes: boolean;
}

export function isHexColor(value: string): boolean {
  return HEX_COLOR_PATTERN.test(value.trim());
}

export function relativeLuminance(hex: string): number {
  const normalized = hex.trim().replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const [lighter, darker] = lumA > lumB ? [lumA, lumB] : [lumB, lumA];
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Evaluates a hex accent against both the botanical ink foreground (`#183c34`)
 * and the paper surfaces (`#f8f8f0`, `#ffffff`). A valid accent must reach at
 * least 4.5:1 against either ink or paper so primary actions remain legible.
 */
export function checkAccentContrast(hex: string): AccentContrastCheck {
  const trimmed = hex.trim();
  if (!isHexColor(trimmed)) {
    return {
      valid: false,
      contrastWithInk: 0,
      contrastWithPaper: 0,
      contrastWithWhite: 0,
      bestContrast: 0,
      recommendedForeground: BRAND_INK_HEX,
      passes: false,
    };
  }

  const contrastWithInk = contrastRatio(trimmed, BRAND_INK_HEX);
  const contrastWithPaper = contrastRatio(trimmed, BRAND_PAPER_HEX);
  const contrastWithWhite = contrastRatio(trimmed, BRAND_WHITE_HEX);
  const useInk = contrastWithInk >= contrastWithPaper;
  const bestContrast = useInk ? contrastWithInk : contrastWithPaper;

  return {
    valid: true,
    contrastWithInk,
    contrastWithPaper,
    contrastWithWhite,
    bestContrast,
    recommendedForeground: useInk ? BRAND_INK_HEX : BRAND_PAPER_HEX,
    passes: bestContrast >= MIN_ACCENT_CONTRAST,
  };
}

/**
 * Effective branding resolved on the server (share override -> album -> organization).
 * Footer attribution visibility is organization-scoped (`organizations.footer_enabled`)
 * so studio policy applies consistently across all public links.
 */
export interface ResolvedBranding {
  title: string;
  /** Upload-only local path (`/api/branding/logo/...`), not an external URL; null when unset. */
  logo: string | null;
  accent: string | null;
  welcomeMessage: string | null;
  footerEnabled: boolean;
}

export interface DerivedBrandPalette {
  accent: string;
  accentInk: string;
  accentBorder: string;
  ink: string;
  quiet: string;
  line: string;
  rule: string;
  ground: string;
  paper: string;
  surface: string;
  success: string;
  successSurface: string;
}

export type BrandCssVarName =
  | "--brand-accent"
  | "--brand-accent-ink"
  | "--brand-accent-border"
  | "--brand-ink"
  | "--brand-quiet"
  | "--brand-line"
  | "--brand-ground"
  | "--brand-surface"
  | "--brand-success"
  | "--brand-success-surface";

function parseHexRgb(hex: string): [number, number, number] | null {
  const trimmed = hex.trim();
  if (!isHexColor(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function srgbByteToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function linearToSrgbByte(linear: number): number {
  const clamped = Math.max(0, Math.min(1, linear));
  const encoded =
    clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(255, encoded * 255)));
}

function formatRgbHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function rgbToOklch(r: number, g: number, b: number): { L: number; C: number; H: number } {
  const lr = srgbByteToLinear(r);
  const lg = srgbByteToLinear(g);
  const lb = srgbByteToLinear(b);

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const b_ = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const C = Math.hypot(a, b_);
  const rawH = (Math.atan2(b_, a) * 180) / Math.PI;
  return { L, C, H: rawH < 0 ? rawH + 360 : rawH };
}

function oklchToLinearRgb(L: number, C: number, H: number): [number, number, number] {
  const rad = (H * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function oklchToHexGamutSafe(L: number, C: number, H: number): string {
  const inGamut = (chroma: number): boolean => {
    const [r, g, b] = oklchToLinearRgb(L, chroma, H);
    return r >= -0.001 && r <= 1.001 && g >= -0.001 && g <= 1.001 && b >= -0.001 && b <= 1.001;
  };

  let safeC = C;
  if (!inGamut(safeC)) {
    let low = 0;
    let high = C;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (inGamut(mid)) {
        low = mid;
      } else {
        high = mid;
      }
    }
    safeC = low;
  }

  const [lr, lg, lb] = oklchToLinearRgb(L, safeC, H);
  return formatRgbHex(linearToSrgbByte(lr), linearToSrgbByte(lg), linearToSrgbByte(lb));
}

/**
 * Derives a complete Balanced Folio OKLCH palette from any 6-digit hex accent,
 * preserving Potokuadrat's perceptual lightness steps and picking an accessible
 * primary CTA foreground (`accentInk`) against the derived `ink` and `paper`.
 */
export function deriveBrandPalette(accentHex: string): DerivedBrandPalette | null {
  const rgb = parseHexRgb(accentHex);
  if (!rgb) {
    return null;
  }

  const { C, H } = rgbToOklch(rgb[0], rgb[1], rgb[2]);
  const isNeutral = C < 0.018;
  const slotChroma = (base: number, ratio: number): number =>
    isNeutral ? 0.006 : Math.min(0.085, Math.max(base, C * ratio));

  const ink = oklchToHexGamutSafe(0.325, slotChroma(0.042, 0.34), H);
  const quiet = oklchToHexGamutSafe(0.494, slotChroma(0.024, 0.2), H);
  const line = oklchToHexGamutSafe(0.847, slotChroma(0.016, 0.14), H);
  const ground = oklchToHexGamutSafe(0.938, slotChroma(0.018, 0.16), H);
  const paper = oklchToHexGamutSafe(0.976, slotChroma(0.01, 0.08), H);

  const accent = formatRgbHex(rgb[0], rgb[1], rgb[2]);
  const inkContrast = contrastRatio(accent, ink);
  const paperContrast = contrastRatio(accent, paper);
  const accentInk = inkContrast >= paperContrast ? ink : paper;
  const accentBorder = paperContrast < 1.35 ? line : accent;

  return {
    accent,
    accentInk,
    accentBorder,
    ink,
    quiet,
    line,
    rule: line,
    ground,
    paper,
    surface: paper,
    success: ink,
    successSurface: ground,
  };
}

/**
 * Converts an optional brand accent hex string into CSS custom properties so
 * `--ink`, `--quiet`, `--line`, `--rule`, `--ground`, `--paper`, `--surface`,
 * `--accent`, `--accent-ink`, `--accent-border`, `--success`, and
 * `--success-surface` update cohesively. Returns `undefined` when unset/invalid.
 */
export function toBrandCssVars(
  accentHex: string | null | undefined,
): Record<BrandCssVarName, string> | undefined {
  if (!accentHex) {
    return undefined;
  }

  const palette = deriveBrandPalette(accentHex);
  if (!palette) {
    return undefined;
  }

  return {
    "--brand-accent": palette.accent,
    "--brand-accent-ink": palette.accentInk,
    "--brand-accent-border": palette.accentBorder,
    "--brand-ink": palette.ink,
    "--brand-quiet": palette.quiet,
    "--brand-line": palette.line,
    "--brand-ground": palette.ground,
    "--brand-surface": palette.surface,
    "--brand-success": palette.success,
    "--brand-success-surface": palette.successSurface,
  };
}
