"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { DriveStatus, OrganizationSettings } from "@/contracts/admin";
import { ACCENT_PRESETS, isLocalBrandingLogoPath } from "@/contracts/branding";
import {
  getDriveStatusAction,
  updateOrganizationSettingsAction,
} from "@/app/admin/settings/actions";
import { BrandMark } from "@/components/brand-mark";
import { Alert, Button, Field, Input, Switch, Tabs } from "@/components/ui";

import "./share-settings-analytics.css";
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
} from "./branding-override";
import {
  buildAnalyticsRetentionSummary,
  formatDriveSummary,
  MIN_ORGANIZER_PASSWORD_LENGTH,
  validateOrganizerPasswordChange,
} from "./share-analytics";

export interface SettingsFormProps {
  initialSettings: OrganizationSettings;
  driveStatus: DriveStatus;
  serviceAccountEmail?: string | null;
  currentUser: {
    name: string;
    email: string;
    role: string;
  };
}

export function SettingsForm({
  initialSettings,
  driveStatus: initialDriveStatus,
  serviceAccountEmail = null,
  currentUser,
}: SettingsFormProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("branding");

  const [name, setName] = useState(initialSettings.name);
  const [title, setTitle] = useState(initialSettings.title ?? "");
  const [accent, setAccent] = useState(initialSettings.accent ?? "");
  const [logo, setLogo] = useState(initialSettings.logo ?? "");
  const [stripMetadata, setStripMetadata] = useState(initialSettings.stripMetadata);
  const [footerEnabled, setFooterEnabled] = useState(initialSettings.footerEnabled);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [accentError, setAccentError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [accountName, setAccountName] = useState(currentUser.name);
  const [savingAccount, setSavingAccount] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [driveStatus, setDriveStatus] = useState<DriveStatus>(initialDriveStatus);
  const [dbHealth, setDbHealth] = useState<"unknown" | "up" | "down">("unknown");
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "danger";
    title: string;
    message: string;
  } | null>(null);

  const trimmedLogo = logo.trim();
  const hasLocalLogo = Boolean(trimmedLogo && isLocalBrandingLogoPath(trimmedLogo));
  const hasLegacyExternalLogo = Boolean(trimmedLogo && !hasLocalLogo);
  const previewLogo = hasLocalLogo ? trimmedLogo : null;

  const trimmedAccent = accent.trim();
  const effectiveAccentHex = isValidHexColor(trimmedAccent)
    ? trimmedAccent.toLowerCase()
    : DEFAULT_BRAND_ACCENT_HEX;
  const contrastReport = trimmedAccent
    ? evaluateAccentContrast(trimmedAccent)
    : evaluateAccentContrast(DEFAULT_BRAND_ACCENT_HEX);

  const retention = buildAnalyticsRetentionSummary(initialSettings.analyticsRetentionMonths);
  const driveSummary = formatDriveSummary(driveStatus);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFeedback({
        tone: "danger",
        title: "Organization name required",
        message: "Enter an organization name before saving.",
      });
      return;
    }

    if (trimmedLogo && !isLocalBrandingLogoPath(trimmedLogo)) {
      const message =
        "Upload a local PNG, JPEG, or WebP logo image or clear the logo. External URLs are not allowed.";
      setLogoError(message);
      setFeedback({
        tone: "danger",
        title: "Upload-only logo required",
        message,
      });
      return;
    }

    if (trimmedAccent && !isValidHexColor(trimmedAccent)) {
      const message = "Use a six-digit hex color like #d9ef63.";
      setAccentError(message);
      setFeedback({
        tone: "danger",
        title: "Invalid accent color",
        message,
      });
      return;
    }

    setLogoError(null);
    setAccentError(null);
    setSaving(true);
    setFeedback(null);

    const result = await updateOrganizationSettingsAction({
      name: trimmedName,
      title: title.trim() || null,
      logo: trimmedLogo || null,
      accent: trimmedAccent || null,
      footerEnabled,
      stripMetadata,
    });

    setSaving(false);

    if (!result.ok) {
      setFeedback({
        tone: "danger",
        title: "Could not save settings",
        message: result.error,
      });
      return;
    }

    setName(result.data.settings.name);
    setTitle(result.data.settings.title ?? "");
    setLogo(result.data.settings.logo ?? "");
    setAccent(result.data.settings.accent ?? "");
    setFooterEnabled(result.data.settings.footerEnabled);
    setStripMetadata(result.data.settings.stripMetadata);

    setFeedback({
      tone: "success",
      title: "Settings saved",
      message: "Organization branding and delivery defaults are updated.",
    });
    router.refresh();
  };

  const handleUploadLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadingLogo || saving) {
      return;
    }

    const fileError = validateBrandingLogoFile(file);
    if (fileError) {
      setLogoError(fileError);
      setFeedback({
        tone: "danger",
        title: "Logo upload failed",
        message: fileError,
      });
      return;
    }

    const form = new FormData();
    form.append("file", file);

    setUploadingLogo(true);
    setLogoError(null);
    setFeedback(null);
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
        const message = body?.error ?? "Unable to upload logo image.";
        setLogoError(message);
        setFeedback({
          tone: "danger",
          title: "Logo upload failed",
          message,
        });
        return;
      }

      setLogo(body.url);
      setFeedback({
        tone: "success",
        title: "Logo uploaded",
        message: "Save settings to apply this logo across public shares.",
      });
    } catch {
      const message = "Network error while uploading logo.";
      setLogoError(message);
      setFeedback({
        tone: "danger",
        title: "Logo upload failed",
        message,
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleClearLogo = () => {
    setLogoError(null);
    setLogo("");
  };

  const handleSaveAccountName = async () => {
    if (savingAccount || !accountName.trim()) {
      return;
    }

    setSavingAccount(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/auth/update-user", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: accountName.trim() }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setFeedback({
          tone: "danger",
          title: "Could not update profile",
          message: body?.message ?? "Unable to update account name.",
        });
        return;
      }

      setFeedback({
        tone: "success",
        title: "Profile updated",
        message: "Your display name has been updated.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Could not update profile",
        message: "Network error while updating profile.",
      });
    } finally {
      setSavingAccount(false);
    }
  };

  const handleChangePassword = async () => {
    if (savingPassword) {
      return;
    }

    const validationError = validateOrganizerPasswordChange(currentPassword, newPassword);
    if (validationError) {
      setFeedback({
        tone: "danger",
        title: "Check password",
        message: validationError,
      });
      return;
    }

    setSavingPassword(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setFeedback({
          tone: "danger",
          title: "Password change failed",
          message: body?.message ?? "Check your current password and try again.",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setFeedback({
        tone: "success",
        title: "Password updated",
        message: "Your organizer password has been changed.",
      });
    } catch {
      setFeedback({
        tone: "danger",
        title: "Password change failed",
        message: "Network error while changing password.",
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRunHealthCheck = async () => {
    if (checkingHealth) {
      return;
    }

    setCheckingHealth(true);
    try {
      const [healthRes, driveRes] = await Promise.all([
        fetch("/api/health"),
        getDriveStatusAction(),
      ]);

      const healthJson = (await healthRes.json().catch(() => null)) as {
        database?: string;
      } | null;
      setDbHealth(healthRes.ok && healthJson?.database === "up" ? "up" : "down");

      if (driveRes.ok) {
        setDriveStatus(driveRes.data);
      }
    } catch {
      setDbHealth("down");
    } finally {
      setCheckingHealth(false);
    }
  };

  return (
    <section className="admin-page" aria-labelledby="settings-heading">
      <header className="admin-page-header">
        <div>
          <h1 id="settings-heading">Settings</h1>
          <p className="auth-lede">
            Organization, privacy, and access. Every share default is visible here.
          </p>
        </div>
      </header>

      <nav className="settings-subnav" aria-label="Settings pages">
        <Link
          href="/admin/settings"
          aria-current="page"
          className="settings-subnav-link is-active"
        >
          Branding &amp; Delivery
        </Link>
        <Link href="/admin/settings/users" className="settings-subnav-link">
          Users
        </Link>
        <Link href="/admin/settings/audit" className="settings-subnav-link">
          Audit log
        </Link>
      </nav>

      {feedback && (
        <Alert
          tone={feedback.tone}
          title={feedback.title}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.message}
        </Alert>
      )}

      <div className="admin-settings-sections">
        <Tabs
          ariaLabel="Settings sections"
          activeId={activeTab}
          onChange={setActiveTab}
          tabs={[
            {
              id: "branding",
              label: "Branding & Delivery",
              content: (
                <div className="admin-settings-panel">
                  <div className="settings-o8-columns">
                    <form
                      onSubmit={handleSubmit}
                      className="settings-o8-main"
                      noValidate
                    >
                      <section
                        className="settings-card"
                        aria-labelledby="settings-branding-heading"
                      >
                        <div className="settings-card-head">
                          <h2
                            id="settings-branding-heading"
                            className="settings-card-eyebrow"
                          >
                            Organization branding
                          </h2>
                        </div>

                        <p className="settings-card-copy">
                          Default studio identity inherited by every guest share folio
                          unless overridden per share.
                        </p>

                        <div className="specimen-form-grid">
                          <Field
                            htmlFor="org-name"
                            label="Organization name"
                            optionalLabel="Required"
                            hint="Shown in the admin spine and studio records."
                          >
                            <Input
                              id="org-name"
                              value={name}
                              maxLength={120}
                              onChange={(e) => setName(e.target.value)}
                              disabled={saving}
                              required
                            />
                          </Field>

                          <Field
                            htmlFor="org-title"
                            label="Public folio title"
                            optionalLabel="Optional"
                            hint="Displayed in the top bar and share headers."
                          >
                            <Input
                              id="org-title"
                              value={title}
                              maxLength={120}
                              onChange={(e) => setTitle(e.target.value)}
                              disabled={saving}
                              placeholder="Atelier Kusuma"
                            />
                          </Field>
                        </div>

                        <Field
                          htmlFor="org-accent"
                          label="Accent color"
                          optionalLabel="Optional"
                          hint="Pick a curated swatch or enter any 6-digit hex color (#rrggbb)."
                          error={accentError ?? undefined}
                        >
                          <div className="admin-dialog-stack">
                            <div className="settings-accent-input-row">
                              <input
                                type="color"
                                className="settings-accent-picker"
                                aria-label="Pick organization accent color"
                                value={effectiveAccentHex}
                                disabled={saving}
                                onChange={(e) => {
                                  setAccent(e.target.value);
                                  setAccentError(null);
                                }}
                              />
                              <Input
                                id="org-accent"
                                value={accent}
                                maxLength={7}
                                invalid={Boolean(accentError)}
                                onChange={(e) => {
                                  setAccent(e.target.value);
                                  setAccentError(null);
                                }}
                                disabled={saving}
                                placeholder={DEFAULT_BRAND_ACCENT_HEX}
                              />
                              {trimmedAccent && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={saving}
                                  onClick={() => {
                                    setAccent("");
                                    setAccentError(null);
                                  }}
                                >
                                  Clear
                                </Button>
                              )}
                            </div>

                            <div
                              className="brand-accent-presets"
                              role="group"
                              aria-label="Accent presets"
                            >
                              {ACCENT_PRESETS.map((preset) => {
                                const active =
                                  trimmedAccent.toLowerCase() === preset.hex;
                                return (
                                  <button
                                    key={preset.hex}
                                    type="button"
                                    aria-pressed={active}
                                    className={`brand-accent-swatch ${
                                      active ? "is-active" : ""
                                    }`.trim()}
                                    onClick={() => {
                                      setAccent(preset.hex);
                                      setAccentError(null);
                                    }}
                                    disabled={saving}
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

                            {contrastReport ? (
                              <div
                                className={`settings-contrast-badge ${
                                  contrastReport.status === "fail" ? "is-fail" : ""
                                }`.trim()}
                                aria-live="polite"
                              >
                                <div className="settings-contrast-head">
                                  <div className="settings-contrast-samples">
                                    <span
                                      className="settings-contrast-chip"
                                      style={{
                                        backgroundColor: contrastReport.hex,
                                        color: contrastReport.recommendedForeground,
                                      }}
                                    >
                                      Primary action
                                    </span>
                                    <span
                                      className="settings-contrast-chip"
                                      style={{
                                        backgroundColor: BRAND_SURFACE_HEX,
                                        color: contrastReport.hex,
                                      }}
                                    >
                                      On paper
                                    </span>
                                  </div>

                                  <div className="settings-contrast-ratios">
                                    <span>
                                      vs ink ({BRAND_INK_HEX}):{" "}
                                      <strong>
                                        {formatContrastRatio(contrastReport.inkRatio)}
                                      </strong>
                                      {contrastReport.passesInkAA ? " · AA pass" : ""}
                                    </span>
                                    <span>
                                      vs surface ({BRAND_SURFACE_HEX}):{" "}
                                      <strong>
                                        {formatContrastRatio(contrastReport.surfaceRatio)}
                                      </strong>
                                      {contrastReport.passesSurfaceAA ? " · AA pass" : ""}
                                      {!contrastReport.passesAA ? " · Low" : ""}
                                    </span>
                                  </div>
                                </div>
                                <p className="settings-contrast-note">
                                  {trimmedAccent ? "" : "Default accent · "}
                                  {contrastReport.message}
                                </p>
                                {trimmedAccent && contrastReport.passesAA && (
                                  <DerivedPaletteStrip accentHex={contrastReport.hex} />
                                )}
                              </div>
                            ) : (
                              <p className="settings-contrast-note">
                                Enter a 6-digit hex color like #d9ef63 to verify contrast
                                against {BRAND_INK_HEX} and {BRAND_SURFACE_HEX}.
                              </p>
                            )}
                          </div>
                        </Field>

                        <Field
                          htmlFor="org-logo"
                          label="Logo image"
                          optionalLabel="Optional"
                          hint="Upload a local PNG, JPEG, or WebP file (up to 2 MB). External URLs are disabled."
                          error={logoError ?? undefined}
                        >
                          <div className="settings-logo-box">
                            <BrandMark
                              title={title.trim() || name.trim() || "Potokuadrat"}
                              logo={previewLogo}
                            />

                            <div className="settings-logo-copy">
                              {hasLocalLogo ? (
                                <>
                                  <strong>Uploaded studio logo</strong>
                                  <span title={trimmedLogo}>
                                    {formatBrandingLogoFilename(trimmedLogo)}
                                  </span>
                                </>
                              ) : hasLegacyExternalLogo ? (
                                <>
                                  <strong>Legacy external logo</strong>
                                  <span>
                                    Upload a local image or clear to use the initial mark.
                                  </span>
                                </>
                              ) : (
                                <>
                                  <strong>Using title initial mark</strong>
                                  <span>No uploaded studio logo set yet.</span>
                                </>
                              )}
                            </div>

                            <div className="settings-logo-actions">
                              <input
                                ref={logoInputRef}
                                id="org-logo"
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) => void handleUploadLogo(e)}
                                disabled={saving || uploadingLogo}
                                hidden
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                loading={uploadingLogo}
                                disabled={saving}
                                onClick={() => logoInputRef.current?.click()}
                              >
                                {trimmedLogo ? "Replace logo" : "Upload logo"}
                              </Button>
                              {trimmedLogo && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={saving || uploadingLogo}
                                  onClick={handleClearLogo}
                                >
                                  Clear
                                </Button>
                              )}
                            </div>
                          </div>
                        </Field>
                      </section>

                      <section
                        className="settings-card"
                        aria-labelledby="settings-privacy-heading"
                      >
                        <div className="settings-card-head">
                          <h2
                            id="settings-privacy-heading"
                            className="settings-card-eyebrow"
                          >
                            Delivery &amp; privacy
                          </h2>
                        </div>

                        <p className="settings-card-copy">
                          Control EXIF/IPTC metadata stripping on thumbnails and web
                          exports, plus studio footer attribution.
                        </p>

                        <div className="specimen-selection-stack">
                          <Switch
                            id="strip-metadata"
                            checked={stripMetadata}
                            onChange={setStripMetadata}
                            disabled={saving}
                            label="Strip EXIF & IPTC metadata by default"
                            description="EXIF, XMP, IPTC, and GPS removed before caching. Recommended for public client links."
                          />

                          {!stripMetadata && (
                            <div className="settings-privacy-warning">
                              <Alert
                                tone="warning"
                                title="EXIF & GPS metadata will remain in thumbnails"
                                action={
                                  <Link
                                    href="/admin/settings/audit"
                                    className="ui-btn ui-btn-secondary ui-btn-sm settings-privacy-audit-link"
                                  >
                                    <span className="ui-btn-label">View audit log</span>
                                  </Link>
                                }
                              >
                                Disabling EXIF/IPTC stripping leaves camera metadata, author
                                fields, and GPS coordinates embedded in generated thumbnails
                                and web exports. Original files on Google Drive remain
                                untouched.
                              </Alert>
                            </div>
                          )}

                          <Switch
                            id="footer-enabled"
                            checked={footerEnabled}
                            onChange={setFooterEnabled}
                            disabled={saving}
                            label="Show studio attribution in share footer"
                          />
                        </div>
                      </section>

                      <div className="admin-settings-actions">
                        <Button
                          type="submit"
                          variant="primary"
                          size="md"
                          loading={saving}
                          disabled={saving || uploadingLogo}
                        >
                          Save settings
                        </Button>
                      </div>
                    </form>

                    <aside
                      className="settings-o8-aside"
                      aria-label="Analytics retention and Drive status"
                    >
                      <section
                        className="settings-card"
                        aria-labelledby="settings-analytics-heading"
                      >
                        <div className="settings-card-head">
                          <h2
                            id="settings-analytics-heading"
                            className="settings-card-eyebrow"
                          >
                            Analytics
                          </h2>
                        </div>

                        <div className="settings-retention-row">
                          <span className="settings-retention-label">Retention</span>
                          <strong className="settings-retention-value">
                            {retention.windowLabel}
                          </strong>
                        </div>

                        <div className="settings-retention-meta">
                          <span className="settings-retention-env">
                            Configured via <code>{retention.envVar}</code>
                          </span>
                          <p className="settings-card-copy">{retention.privacySummary}</p>
                          <p className="settings-card-copy">{retention.pruningSummary}</p>
                        </div>
                      </section>

                      <section
                        className="settings-card"
                        aria-labelledby="settings-drive-heading"
                      >
                        <div className="settings-card-head">
                          <h2
                            id="settings-drive-heading"
                            className="settings-card-eyebrow"
                          >
                            Drive
                          </h2>
                          <span className={`admin-status-pill ${driveSummary.pillClass}`}>
                            {driveSummary.statusLabel}
                          </span>
                        </div>

                        <p className="settings-card-copy">
                          <strong>{driveSummary.headline}</strong> — {driveSummary.detail}
                        </p>

                        <div className="settings-drive-account">
                          <span>Service account</span>
                          {serviceAccountEmail ? (
                            <code>{serviceAccountEmail}</code>
                          ) : (
                            <span>
                              Read from <code>GOOGLE_DRIVE_KEY_FILE</code> on the server.
                            </span>
                          )}
                          <span>
                            Folders must be shared with this service account (Viewer).
                          </span>
                        </div>

                        <div className="settings-drive-footer">
                          <Link
                            href="/admin/drive"
                            className="ui-btn ui-btn-secondary ui-btn-sm"
                          >
                            <span className="ui-btn-label">Open Drive overview →</span>
                          </Link>
                        </div>
                      </section>
                    </aside>
                  </div>
                </div>
              ),
            },
            {
              id: "account",
              label: "My Account",
              content: (
                <div className="admin-settings-panel">
                  <div className="admin-account-group">
                    <h2 className="admin-subsection-title">Profile</h2>
                    <p className="admin-settings-intro">
                      Update your organizer display name for this installation.
                    </p>

                    <div className="specimen-form-grid">
                      <Field htmlFor="account-name" label="Display name">
                        <Input
                          id="account-name"
                          value={accountName}
                          onChange={(e) => setAccountName(e.target.value)}
                          disabled={savingAccount}
                        />
                      </Field>

                      <Field htmlFor="account-email" label="Email">
                        <Input id="account-email" value={currentUser.email} disabled />
                      </Field>
                    </div>

                    <div>
                      <Button
                        variant="secondary"
                        loading={savingAccount}
                        disabled={!accountName.trim() || savingAccount}
                        onClick={() => void handleSaveAccountName()}
                      >
                        Update profile
                      </Button>
                    </div>
                  </div>

                  <div className="admin-account-group is-separated">
                    <h2 className="admin-subsection-title">Password</h2>
                    <p className="admin-settings-intro">
                      Rotate your sign-in password. New passwords require at least{" "}
                      {MIN_ORGANIZER_PASSWORD_LENGTH} characters.
                    </p>

                    <div className="specimen-form-grid">
                      <Field htmlFor="account-current-password" label="Current password">
                        <Input
                          id="account-current-password"
                          type="password"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          disabled={savingPassword}
                        />
                      </Field>

                      <Field
                        htmlFor="account-new-password"
                        label="New password"
                        hint={`At least ${MIN_ORGANIZER_PASSWORD_LENGTH} characters.`}
                      >
                        <Input
                          id="account-new-password"
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          disabled={savingPassword}
                        />
                      </Field>
                    </div>

                    <div>
                      <Button
                        variant="secondary"
                        loading={savingPassword}
                        disabled={!currentPassword || !newPassword || savingPassword}
                        onClick={() => void handleChangePassword()}
                      >
                        Change password
                      </Button>
                    </div>
                  </div>
                </div>
              ),
            },
            {
              id: "system",
              label: "System",
              content: (
                <div className="admin-settings-panel">
                  <p className="admin-settings-intro">
                    Live database and Google Drive service-account diagnostics.
                  </p>

                  <Alert
                    tone={
                      dbHealth === "up"
                        ? "success"
                        : dbHealth === "down"
                          ? "danger"
                          : "neutral"
                    }
                    title={
                      dbHealth === "up"
                        ? "Postgres database reachable"
                        : dbHealth === "down"
                          ? "Postgres database unreachable"
                          : "Database check not run yet"
                    }
                  >
                    Checked via <code>/api/health</code>.
                  </Alert>

                  <Alert tone={driveSummary.tone} title={driveSummary.headline}>
                    {driveSummary.detail}
                  </Alert>

                  <div className="specimen-inline-cluster">
                    <Button
                      variant="secondary"
                      loading={checkingHealth}
                      onClick={() => void handleRunHealthCheck()}
                    >
                      Run health check
                    </Button>
                    <Link
                      href="/admin/drive"
                      className="ui-btn ui-btn-ghost ui-btn-md"
                    >
                      <span className="ui-btn-label">Inspect Drive →</span>
                    </Link>
                  </div>
                </div>
              ),
            },
          ]}
        />
      </div>
    </section>
  );
}
