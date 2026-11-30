"use client";

import { useRef, useState, type ChangeEvent } from "react";

import { ACCENT_PRESETS, isLocalBrandingLogoPath } from "@/contracts/branding";
import { BrandMark } from "@/components/brand-mark";
import { Button, Field, Input, Textarea } from "@/components/ui";

import "./album-share-parity.css";
import { DerivedPaletteStrip } from "./derived-palette-strip";
import {
  BRAND_INK_HEX,
  BRAND_SURFACE_HEX,
  DEFAULT_BRAND_ACCENT_HEX,
  evaluateAccentContrast,
  formatBrandingLogoFilename,
  formatContrastRatio,
  isValidHexColor,
  validateBrandingLogoFile,
  type BrandingValidationErrors,
} from "./branding-override";

export interface BrandingOverrideFieldsProps {
  idPrefix: string;
  title: string;
  logo: string;
  accent: string;
  welcomeMessage: string;
  orgDefaults: {
    name: string;
    title: string | null;
    logo: string | null;
    accent: string | null;
  };
  errors?: BrandingValidationErrors;
  disabled?: boolean;
  onChangeTitle: (value: string) => void;
  onChangeLogo: (value: string) => void;
  onChangeAccent: (value: string) => void;
  onChangeWelcomeMessage: (value: string) => void;
}

export function BrandingOverrideFields({
  idPrefix,
  title,
  logo,
  accent,
  welcomeMessage,
  orgDefaults,
  errors,
  disabled = false,
  onChangeTitle,
  onChangeLogo,
  onChangeAccent,
  onChangeWelcomeMessage,
}: BrandingOverrideFieldsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const trimmedLogo = logo.trim();
  const hasLocalLogo = Boolean(trimmedLogo && isLocalBrandingLogoPath(trimmedLogo));
  const hasLegacyExternalLogo = Boolean(trimmedLogo && !hasLocalLogo);
  const effectiveLogo = hasLocalLogo
    ? trimmedLogo
    : !trimmedLogo
      ? orgDefaults.logo
      : null;

  const trimmedAccent = accent.trim();
  const fallbackAccent =
    orgDefaults.accent && isValidHexColor(orgDefaults.accent)
      ? orgDefaults.accent
      : DEFAULT_BRAND_ACCENT_HEX;
  const pickerHex = isValidHexColor(trimmedAccent)
    ? trimmedAccent.toLowerCase()
    : fallbackAccent.toLowerCase();
  const contrastReport = trimmedAccent
    ? evaluateAccentContrast(trimmedAccent)
    : evaluateAccentContrast(fallbackAccent);

  const handleUploadLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadingLogo || disabled) {
      return;
    }

    const fileError = validateBrandingLogoFile(file);
    if (fileError) {
      setUploadError(fileError);
      return;
    }

    const form = new FormData();
    form.append("file", file);

    setUploadingLogo(true);
    setUploadError(null);
    try {
      const res = await fetch("/api/admin/branding/logo", {
        method: "POST",
        body: form,
      });
      const body = (await res.json().catch(() => null)) as {
        url?: string;
        error?: string;
      } | null;

      if (!res.ok || !body?.url || !isLocalBrandingLogoPath(body.url)) {
        setUploadError(body?.error ?? "Unable to upload logo image.");
        return;
      }

      onChangeLogo(body.url);
    } catch {
      setUploadError("Network error while uploading logo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleClearLogo = () => {
    setUploadError(null);
    onChangeLogo("");
  };

  return (
    <div className="admin-dialog-stack">
      <div className="specimen-form-grid">
        <Field
          htmlFor={`${idPrefix}-branding-title`}
          label="Gallery title override"
          optionalLabel="Optional"
          error={errors?.title}
        >
          <Input
            id={`${idPrefix}-branding-title`}
            value={title}
            maxLength={120}
            disabled={disabled}
            invalid={Boolean(errors?.title)}
            placeholder={orgDefaults.title || orgDefaults.name}
            onChange={(event) => onChangeTitle(event.target.value)}
          />
        </Field>

        <Field
          htmlFor={`${idPrefix}-branding-logo`}
          label="Logo image override"
          optionalLabel="Optional"
          hint="Upload a local PNG, JPEG, or WebP file (up to 2 MB). External URLs are disabled."
          error={uploadError ?? errors?.logo}
        >
          <div className="brand-upload-box">
            <BrandMark
              title={title.trim() || orgDefaults.title || orgDefaults.name}
              logo={effectiveLogo}
            />

            <div className="brand-upload-copy">
              {hasLocalLogo ? (
                <>
                  <strong>Custom logo uploaded</strong>
                  <span title={trimmedLogo}>{formatBrandingLogoFilename(trimmedLogo)}</span>
                </>
              ) : hasLegacyExternalLogo ? (
                <>
                  <strong>Legacy external logo</strong>
                  <span>Upload a local image or clear to inherit organization defaults.</span>
                </>
              ) : orgDefaults.logo ? (
                <>
                  <strong>Inheriting organization logo</strong>
                  <span>Upload an image to override it on this share.</span>
                </>
              ) : (
                <>
                  <strong>Using title initial mark</strong>
                  <span>No custom logo set yet.</span>
                </>
              )}
            </div>

            <div className="brand-upload-actions">
              <input
                ref={fileInputRef}
                id={`${idPrefix}-branding-logo`}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => void handleUploadLogo(event)}
                disabled={disabled || uploadingLogo}
                hidden
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={uploadingLogo}
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                {trimmedLogo ? "Replace logo" : "Upload logo"}
              </Button>
              {trimmedLogo && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled || uploadingLogo}
                  onClick={handleClearLogo}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
        </Field>
      </div>

      <Field
        htmlFor={`${idPrefix}-branding-accent`}
        label="Accent color override"
        optionalLabel="Optional"
        hint={
          orgDefaults.accent
            ? `Organization default: ${orgDefaults.accent}. Pick a curated swatch or enter any 6-digit hex color.`
            : "Pick a curated swatch or enter any 6-digit hex color (#rrggbb)."
        }
        error={errors?.accent}
      >
        <div className="brand-accent-stack">
          <div className="brand-accent-presets" role="group" aria-label="Accent color presets">
            {ACCENT_PRESETS.map((preset) => {
              const active = trimmedAccent.toLowerCase() === preset.hex;
              return (
                <button
                  key={preset.hex}
                  type="button"
                  aria-pressed={active}
                  className={`brand-accent-swatch ${active ? "is-active" : ""}`.trim()}
                  onClick={() => onChangeAccent(preset.hex)}
                  disabled={disabled}
                  title={`${preset.label} (${preset.hex})`}
                >
                  <span
                    className="brand-accent-dot"
                    style={{ backgroundColor: preset.hex }}
                    aria-hidden="true"
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <div className="brand-accent-input-row">
            <input
              type="color"
              className="brand-accent-picker"
              aria-label="Pick custom accent color"
              value={pickerHex}
              disabled={disabled}
              onChange={(event) => onChangeAccent(event.target.value)}
            />
            <Input
              id={`${idPrefix}-branding-accent`}
              value={accent}
              maxLength={7}
              disabled={disabled}
              invalid={Boolean(errors?.accent)}
              placeholder={orgDefaults.accent ?? DEFAULT_BRAND_ACCENT_HEX}
              onChange={(event) => onChangeAccent(event.target.value)}
            />
            {trimmedAccent && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => onChangeAccent("")}
              >
                Clear
              </Button>
            )}
          </div>

          {contrastReport ? (
            <div
              className={`brand-contrast-panel ${
                contrastReport.status === "warn"
                  ? "is-warn"
                  : contrastReport.status === "fail"
                    ? "is-fail"
                    : ""
              }`.trim()}
              aria-live="polite"
            >
              <div className="brand-contrast-row">
                <div className="brand-contrast-samples">
                  <span
                    className="brand-contrast-chip"
                    style={{
                      backgroundColor: contrastReport.hex,
                      color: contrastReport.recommendedForeground,
                    }}
                  >
                    Primary action
                  </span>
                  <span
                    className="brand-contrast-chip"
                    style={{
                      backgroundColor: BRAND_SURFACE_HEX,
                      color: contrastReport.hex,
                    }}
                  >
                    On paper
                  </span>
                </div>

                <div className="brand-contrast-ratios">
                  <span>
                    vs ink ({BRAND_INK_HEX}):{" "}
                    <span className="brand-contrast-status">
                      {formatContrastRatio(contrastReport.inkRatio)}
                    </span>
                    {contrastReport.passesInkAA ? " · AA pass" : ""}
                  </span>
                  <span>
                    vs surface ({BRAND_SURFACE_HEX}):{" "}
                    <span className="brand-contrast-status">
                      {formatContrastRatio(contrastReport.surfaceRatio)}
                    </span>
                    {contrastReport.passesSurfaceAA ? " · AA pass" : ""}
                    {!contrastReport.passesAA ? " · Low" : ""}
                  </span>
                </div>
              </div>
              <p className="brand-contrast-note">
                {trimmedAccent ? "" : "Inherited default · "}
                {contrastReport.message}
              </p>
              {contrastReport.passesAA && (
                <DerivedPaletteStrip accentHex={contrastReport.hex} />
              )}
            </div>
          ) : (
            <p className="brand-contrast-note">
              Enter a 6-digit hex color like #d9ef63 to verify contrast against{" "}
              {BRAND_INK_HEX} and {BRAND_SURFACE_HEX}.
            </p>
          )}
        </div>
      </Field>

      <Field
        htmlFor={`${idPrefix}-branding-welcome`}
        label="Welcome message"
        optionalLabel="Optional"
        hint="Shown in the client folio introduction when set."
        error={errors?.welcomeMessage}
      >
        <Textarea
          id={`${idPrefix}-branding-welcome`}
          rows={3}
          value={welcomeMessage}
          maxLength={500}
          currentLength={welcomeMessage.length}
          disabled={disabled}
          invalid={Boolean(errors?.welcomeMessage)}
          placeholder="Write a brief note for guests opening this gallery…"
          onChange={(event) => onChangeWelcomeMessage(event.target.value)}
        />
      </Field>
    </div>
  );
}
