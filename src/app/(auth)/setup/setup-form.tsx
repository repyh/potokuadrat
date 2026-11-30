"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent,
} from "react";

import {
  ACCENT_PRESETS,
  BRAND_INK_HEX,
  checkAccentContrast,
  deriveBrandPalette,
  isHexColor,
} from "@/contracts/branding";
import { Alert, Button, Field, Input } from "@/components/ui";

import { setupAction, type SetupState } from "./actions";

const initialState: SetupState = {};
const DEFAULT_ACCENT = ACCENT_PRESETS[0].hex;
const ALLOWED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

function CheckGlyph() {
  return (
    <svg className="setup-swatch-svg" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path
        d="M2.2 6.3 4.8 8.9 9.8 3.2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
    </svg>
  );
}

function SlidersGlyph() {
  return (
    <svg className="setup-swatch-svg" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path
        d="M1.5 3h9M1.5 6h9M1.5 9h9"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="square"
      />
      <rect x="3" y="1.75" width="2" height="2.5" fill="currentColor" />
      <rect x="7" y="4.75" width="2" height="2.5" fill="currentColor" />
      <rect x="4.5" y="7.75" width="2" height="2.5" fill="currentColor" />
    </svg>
  );
}

function UploadGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 10.5V2.5M8 2.5 4.75 5.75M8 2.5l3.25 3.25M2.5 10.5v2.25A.75.75 0 0 0 3.25 13.5h9.5a.75.75 0 0 0 .75-.75V10.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  );
}

function formatRatio(value: number): string {
  return `${value.toFixed(1)}:1`;
}

export interface SetupFormProps {
  onAccentPreviewChange?: (hex: string) => void;
}

export function SetupForm({ onAccentPreviewChange }: SetupFormProps = {}) {
  const [state, formAction, pending] = useActionState(setupAction, initialState);
  const [orgName, setOrgName] = useState(state.fields?.organizationName ?? "");
  const [accent, setAccent] = useState(state.fields?.accent || DEFAULT_ACCENT);
  const [customOpen, setCustomOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [logoFileName, setLogoFileName] = useState<string | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (logoPreviewUrl) {
        URL.revokeObjectURL(logoPreviewUrl);
      }
    };
  }, [logoPreviewUrl]);

  const trimmedAccent = accent.trim();
  const normalizedAccent = trimmedAccent.toLowerCase();
  const matchedPreset = ACCENT_PRESETS.find((preset) => preset.hex === normalizedAccent);
  const contrast = checkAccentContrast(trimmedAccent || DEFAULT_ACCENT);
  const hasAccentError = trimmedAccent.length > 0 && (!contrast.valid || !contrast.passes);
  const previewHex = contrast.valid ? trimmedAccent : DEFAULT_ACCENT;
  const derivedPalette = deriveBrandPalette(previewHex);

  useEffect(() => {
    onAccentPreviewChange?.(previewHex);
  }, [onAccentPreviewChange, previewHex]);

  const buttonStyle: CSSProperties | undefined =
    contrast.passes && derivedPalette
      ? {
          backgroundColor: derivedPalette.accent,
          borderColor: derivedPalette.accentBorder,
          color: derivedPalette.accentInk,
        }
      : undefined;

  function applySelectedFile(file: File | null) {
    if (logoPreviewUrl) {
      URL.revokeObjectURL(logoPreviewUrl);
      setLogoPreviewUrl(null);
    }

    if (!file) {
      setLogoFileName(null);
      setLogoError(null);
      return;
    }

    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setLogoFileName(null);
      setLogoError("Use a PNG, JPEG, or WebP logo file.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
      setLogoFileName(null);
      setLogoError("Keep logo images at or under 2 MB.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    setLogoError(null);
    setLogoFileName(file.name);
    setLogoPreviewUrl(URL.createObjectURL(file));
  }

  function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    applySelectedFile(event.target.files?.[0] ?? null);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (pending) {
      return;
    }

    const file = event.dataTransfer.files?.[0] ?? null;
    if (!file) {
      return;
    }

    if (fileInputRef.current && typeof DataTransfer !== "undefined") {
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInputRef.current.files = dt.files;
    }
    applySelectedFile(file);
  }

  function clearLogo() {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    applySelectedFile(null);
  }

  return (
    <form action={formAction} className="setup-form" noValidate>
      <div className="setup-form-row">
        <Field htmlFor="organizationName" label="Organization name">
          <Input
            id="organizationName"
            name="organizationName"
            autoComplete="organization"
            placeholder="Organization"
            value={orgName}
            onChange={(event) => setOrgName(event.target.value)}
            required
            disabled={pending}
          />
        </Field>

        <Field htmlFor="name" label="Your name">
          <Input
            id="name"
            name="name"
            autoComplete="name"
            placeholder="Your name"
            defaultValue={state.fields?.name}
            required
            disabled={pending}
          />
        </Field>
      </div>

      <Field htmlFor="email" label="Admin email">
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@studio.com"
          defaultValue={state.fields?.email}
          required
          disabled={pending}
        />
      </Field>

      <Field htmlFor="password" label="Password" hint="At least 12 characters.">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 12 characters"
          minLength={12}
          required
          disabled={pending}
        />
      </Field>

      <Field htmlFor="accent" label="Accent">
        <div className="setup-accent-block">
          <div className="setup-swatch-row" role="group" aria-label="Accent presets">
            {ACCENT_PRESETS.map((preset) => {
              const isActive = normalizedAccent === preset.hex;
              const presetCheck = checkAccentContrast(preset.hex);
              return (
                <button
                  key={preset.hex}
                  type="button"
                  className={`setup-swatch ${isActive ? "is-active" : ""}`.trim()}
                  style={{
                    backgroundColor: preset.hex,
                    color: presetCheck.recommendedForeground,
                  }}
                  onClick={() => setAccent(preset.hex)}
                  disabled={pending}
                  aria-label={`${preset.label} (${preset.hex})`}
                  aria-pressed={isActive}
                  title={`${preset.label} (${preset.hex})`}
                >
                  {isActive && <CheckGlyph />}
                </button>
              );
            })}

            <button
              type="button"
              className={`setup-swatch setup-swatch-custom ${
                customOpen || !matchedPreset ? "is-active" : ""
              }`.trim()}
              onClick={() => setCustomOpen((open) => !open)}
              disabled={pending}
              aria-label="Custom hex color"
              aria-expanded={customOpen || !matchedPreset}
              title="Custom hex color"
            >
              <SlidersGlyph />
            </button>
          </div>

          <div className="setup-custom-picker">
            <div className="setup-custom-row">
              <input
                type="color"
                className="setup-color-native"
                aria-label="Pick custom accent color"
                value={isHexColor(trimmedAccent) ? trimmedAccent : DEFAULT_ACCENT}
                onChange={(event) => {
                  setCustomOpen(true);
                  setAccent(event.target.value.toLowerCase());
                }}
                disabled={pending}
              />

              <div className="setup-hex-field">
                <span className="setup-hex-label" aria-hidden="true">
                  Custom hex
                </span>
                <Input
                  id="accent"
                  name="accent"
                  className="setup-hex-input"
                  value={accent}
                  onChange={(event) => {
                    setCustomOpen(true);
                    setAccent(event.target.value);
                  }}
                  placeholder="#d9ef63"
                  invalid={hasAccentError}
                  disabled={pending}
                />
              </div>
            </div>

            {trimmedAccent.length > 0 &&
              (!contrast.valid ? (
                <p className="setup-contrast-status is-error" role="status">
                  Use a six-digit hex color like #d9ef63.
                </p>
              ) : !contrast.passes ? (
                <p className="setup-contrast-status is-error" role="status">
                  Contrast too low ({formatRatio(contrast.contrastWithInk)} with ink,{" "}
                  {formatRatio(contrast.contrastWithPaper)} against paper). Needs at least 4.5:1.
                </p>
              ) : (
                <p className="setup-contrast-status is-ok" role="status">
                  Contrast OK ·{" "}
                  {contrast.recommendedForeground === BRAND_INK_HEX
                    ? `${formatRatio(contrast.contrastWithInk)} with ink`
                    : `${formatRatio(contrast.contrastWithPaper)} against paper`}
                </p>
              ))}

            <p className="setup-contrast-copy">
              Presets are contrast-checked against the paper surface. A custom hex is checked
              before saving.
            </p>
          </div>
        </div>
      </Field>

      <Field htmlFor="logoFile" label="Logo" optionalLabel="Optional">
        {logoPreviewUrl && logoFileName ? (
          <div className="setup-dropzone-preview">
            <div className="setup-dropzone-preview-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoPreviewUrl} alt="" className="setup-dropzone-thumb" />
              <span className="setup-dropzone-filename">{logoFileName}</span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={clearLogo}
              disabled={pending}
            >
              Remove
            </Button>
          </div>
        ) : null}

        <div
          className={`setup-dropzone ${isDragging ? "is-dragging" : ""}`.trim()}
          style={logoPreviewUrl ? { display: "none" } : undefined}
          onDragOver={(event) => {
            event.preventDefault();
            if (!pending) {
              setIsDragging(true);
            }
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            id="logoFile"
            name="logoFile"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="setup-dropzone-input"
            onChange={handleLogoChange}
            disabled={pending}
          />
          <div className="setup-dropzone-content">
            <UploadGlyph />
            <span>
              <span className="setup-dropzone-title">Upload logo (optional)</span>
              <span className="setup-dropzone-meta">PNG, JPEG, or WebP up to 2 MB</span>
            </span>
          </div>
        </div>

        {logoError && (
          <p className="setup-dropzone-error" role="alert">
            {logoError}
          </p>
        )}
      </Field>

      {state.error && (
        <Alert tone="danger" title="Setup failed">
          {state.error}
        </Alert>
      )}

      <Button
        type="submit"
        className="setup-submit-btn"
        style={buttonStyle}
        iconRight="→"
        loading={pending}
        disabled={pending || hasAccentError || Boolean(logoError)}
      >
        Create installation
      </Button>

      <p className="setup-smtp-note">
        SMTP is configured with environment variables, not here.
      </p>
    </form>
  );
}
