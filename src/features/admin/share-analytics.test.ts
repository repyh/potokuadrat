import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { DriveStatus, OrganizationSettings } from "@/contracts/admin";
import type { ShareDetail } from "@/contracts/share";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/app/admin/shares/actions", () => ({
  addShareRecipientAction: vi.fn(),
  deleteShareAction: vi.fn(),
  reissueMagicLinkAction: vi.fn(),
  removeShareRecipientAction: vi.fn(),
  setSharePhotosAction: vi.fn(),
  updateShareAction: vi.fn(),
}));

vi.mock("@/app/admin/settings/actions", () => ({
  getDriveStatusAction: vi.fn(),
  updateOrganizationSettingsAction: vi.fn(),
}));

import { SettingsForm } from "./settings-form";
import {
  buildAnalyticsRetentionSummary,
  buildShareAnalyticsCards,
  deriveShareLifecycleState,
  formatDriveSummary,
  formatRetentionMonths,
  MIN_ORGANIZER_PASSWORD_LENGTH,
  validateOrganizerPasswordChange,
} from "./share-analytics";
import { ShareDetailView } from "./share-detail-view";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

function sampleShare(overrides: Partial<ShareDetail> = {}): ShareDetail {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    albumId: "22222222-2222-4222-8222-222222222222",
    slug: "k3f9a2",
    mode: "public",
    expiresAt: null,
    allowDownload: true,
    allowedQualities: ["original", "web"],
    stripMetadata: null,
    photoCount: null,
    recipientCount: 0,
    visits: 128,
    uniqueVisitors: 41,
    favoritesCount: 0,
    photoViews: 312,
    downloadsOriginal: 19,
    downloadsWeb: 44,
    lastVisitAt: "2026-11-30T10:00:00.000Z",
    revokedAt: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    branding: null,
    photoIds: null,
    recipients: [],
    ...overrides,
  };
}

function sampleSettings(
  overrides: Partial<OrganizationSettings> = {},
): OrganizationSettings {
  return {
    name: "Atelier Kusuma",
    title: "Atelier Kusuma · Client galleries",
    logo: "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png",
    accent: "#d9ef63",
    footerEnabled: true,
    stripMetadata: true,
    analyticsRetentionMonths: 18,
    updatedAt: "2026-11-29T08:00:00.000Z",
    ...overrides,
  };
}

function sampleDriveStatus(overrides: Partial<DriveStatus> = {}): DriveStatus {
  return {
    state: "reachable",
    message: "Drive is reachable.",
    folderCount: 6,
    checkedAt: "2026-11-30T11:55:00.000Z",
    ...overrides,
  };
}

describe("share-analytics helpers (O14)", () => {
  it("resolves active, expired, and revoked share lifecycle states with revoked precedence", () => {
    const active = deriveShareLifecycleState(
      { revokedAt: null, expiresAt: "2026-12-31T23:59:59.000Z" },
      NOW,
    );
    expect(active.status).toBe("active");
    expect(active.label).toBe("Active");
    expect(active.pillClass).toBe("is-ready");
    expect(active.revokedBannerTitle).toBeNull();

    const expired = deriveShareLifecycleState(
      { revokedAt: null, expiresAt: "2026-11-01T00:00:00.000Z" },
      NOW,
    );
    expect(expired.status).toBe("expired");
    expect(expired.label).toBe("Expired");
    expect(expired.pillClass).toBe("is-failed");
    expect(expired.isExpired).toBe(true);

    const revoked = deriveShareLifecycleState(
      {
        revokedAt: "2026-11-30T09:00:00.000Z",
        expiresAt: "2026-11-01T00:00:00.000Z",
      },
      NOW,
    );
    expect(revoked.status).toBe("revoked");
    expect(revoked.label).toBe("Revoked");
    expect(revoked.pillClass).toBe("is-failed");
    expect(revoked.isRevoked).toBe(true);
    expect(revoked.revokedBannerTitle).toBe("Share link revoked");
    expect(revoked.revokedBannerBody).toContain("3h ago");
    expect(revoked.revokedBannerBody).toContain("historical visits, favorites, photo views, and downloads");
  });

  it("formats the 4-card analytics breakdown for public and password shares", () => {
    const publicCards = buildShareAnalyticsCards(sampleShare(), NOW);
    expect(publicCards).toEqual([
      {
        id: "visits",
        label: "Visits",
        value: "128",
        note: "41 unique visitors",
        secondaryNote: "Last visit 2h ago",
      },
      {
        id: "favorites",
        label: "Favorites",
        value: "0",
        note: "Magic-link sessions only",
      },
      {
        id: "downloads",
        label: "Downloads",
        value: "63",
        note: "Original: 19 · Web 2048: 44",
      },
      {
        id: "photo_views",
        label: "Photo views",
        value: "312",
        note: "Lightbox views · public link, no email recipients",
      },
    ]);

    const passwordCards = buildShareAnalyticsCards(
      sampleShare({
        mode: "password",
        visits: 1,
        uniqueVisitors: 1,
        lastVisitAt: null,
        downloadsOriginal: 0,
        downloadsWeb: 0,
        photoViews: 0,
      }),
      NOW,
    );
    expect(passwordCards[0]?.note).toBe("1 unique visitor");
    expect(passwordCards[0]?.secondaryNote).toBe("No visits yet");
    expect(passwordCards[1]?.note).toBe("Magic-link sessions only");
    expect(passwordCards[3]?.note).toBe(
      "Lightbox views · password link, no email recipients",
    );
  });

  it("formats favorites and recipient counts for magic-link shares", () => {
    const magicCards = buildShareAnalyticsCards(
      sampleShare({
        mode: "magic_link",
        visits: 1240,
        uniqueVisitors: 12,
        favoritesCount: 42,
        photoViews: 1580,
        downloadsOriginal: 1000,
        downloadsWeb: 250,
        recipientCount: 4,
      }),
      NOW,
    );

    expect(magicCards[0]?.value).toBe("1,240");
    expect(magicCards[1]).toEqual({
      id: "favorites",
      label: "Favorites",
      value: "42",
      note: "Guest shortlist across magic-link sessions",
    });
    expect(magicCards[2]).toEqual({
      id: "downloads",
      label: "Downloads",
      value: "1,250",
      note: "Original: 1,000 · Web 2048: 250",
    });
    expect(magicCards[3]).toEqual({
      id: "photo_views",
      label: "Photo views · Recipients",
      value: "1,580",
      note: "Lightbox views · 4 recipients",
    });

    const singleRecipient = buildShareAnalyticsCards(
      sampleShare({ mode: "magic_link", favoritesCount: 0, recipientCount: 1 }),
      NOW,
    );
    expect(singleRecipient[1]?.note).toBe("Guest shortlist · no favorites yet");
    expect(singleRecipient[3]?.note).toBe("Lightbox views · 1 recipient");
  });
});

describe("settings retention, drive summary, and password helpers (O8)", () => {
  it("formats singular, plural, and fallback retention windows", () => {
    expect(formatRetentionMonths(1)).toBe("1 month");
    expect(formatRetentionMonths(12)).toBe("12 months");
    expect(formatRetentionMonths(24)).toBe("24 months");
    expect(formatRetentionMonths(0)).toBe("12 months");
    expect(formatRetentionMonths(-3)).toBe("12 months");

    const summary = buildAnalyticsRetentionSummary(18);
    expect(summary.windowLabel).toBe("18 months");
    expect(summary.envVar).toBe("ANALYTICS_RETENTION_MONTHS");
    expect(summary.privacySummary).toMatch(/first-party/i);
    expect(summary.privacySummary).toMatch(/zero third-party cookies/i);
    expect(summary.pruningSummary).toContain("view_events");
    expect(summary.pruningSummary).toContain("download_events");
    expect(summary.pruningSummary).toContain("audit_events");
    expect(summary.pruningSummary).toContain("18 months");
  });

  it("formats Drive summary states for reachable, failing, and not_configured", () => {
    expect(formatDriveSummary(sampleDriveStatus({ folderCount: 1 }))).toMatchObject({
      tone: "success",
      statusLabel: "Connected",
      headline: "Connected (1 folder visible)",
    });

    expect(formatDriveSummary(sampleDriveStatus({ folderCount: 6 }))).toMatchObject({
      headline: "Connected (6 folders visible)",
    });

    expect(
      formatDriveSummary(
        sampleDriveStatus({ state: "failing", message: "Service account error.", folderCount: null }),
      ),
    ).toMatchObject({
      tone: "danger",
      statusLabel: "Failing",
      headline: "Connection failing",
    });

    expect(
      formatDriveSummary(
        sampleDriveStatus({ state: "not_configured", message: "Not set.", folderCount: null }),
      ),
    ).toMatchObject({
      tone: "neutral",
      statusLabel: "Not configured",
      headline: "Not configured",
    });
  });

  it("enforces the 12-character minimum for organizer password rotation (#107)", () => {
    expect(MIN_ORGANIZER_PASSWORD_LENGTH).toBe(12);
    expect(validateOrganizerPasswordChange("", "a-very-long-password")).toMatch(/current password/i);
    expect(validateOrganizerPasswordChange("old-secret-123", "10chars123")).toMatch(
      /12 characters/i,
    );
    expect(validateOrganizerPasswordChange("old-secret-123", "11chars1234")).toMatch(
      /12 characters/i,
    );
    expect(validateOrganizerPasswordChange("old-secret-123", "12chars12345")).toBeNull();
  });
});

describe("ShareDetailView & SettingsForm rendered markup (O14 & O8)", () => {
  it("renders live analytics breakdown and revoked banner on ShareDetailView", () => {
    const markup = renderToStaticMarkup(
      createElement(ShareDetailView, {
        share: sampleShare({
          mode: "magic_link",
          visits: 128,
          uniqueVisitors: 41,
          favoritesCount: 17,
          photoViews: 205,
          downloadsOriginal: 12,
          downloadsWeb: 30,
          recipientCount: 3,
          revokedAt: "2026-11-30T11:00:00.000Z",
        }),
        albumTitle: "Autumn Wedding",
        albumSlug: "autumn-wedding",
        albumPhotos: [],
        orgDefaults: {
          name: "Atelier Kusuma",
          title: "Atelier Kusuma",
          logo: null,
          accent: "#d9ef63",
          stripMetadata: true,
        },
        now: NOW,
        todayDate: "2026-11-30",
      }),
    );

    expect(markup).not.toContain("Analytics breakdown coming soon");
    expect(markup).toContain(">Revoked<");
    expect(markup).toContain("Share link revoked");
    expect(markup).toContain("128");
    expect(markup).toContain("41 unique visitors");
    expect(markup).toContain("17");
    expect(markup).toContain("42");
    expect(markup).toContain("Original: 12 · Web 2048: 30");
    expect(markup).toContain("205");
    expect(markup).toContain("3 recipients");
    expect(markup).toContain("Share revoked");
  });

  it("renders O8 settings sub-nav, analytics retention panel, Drive block, and 7B upload-only logo", () => {
    const markup = renderToStaticMarkup(
      createElement(SettingsForm, {
        initialSettings: sampleSettings({ stripMetadata: false }),
        driveStatus: sampleDriveStatus(),
        serviceAccountEmail: "potokuadrat@project.iam.gserviceaccount.com",
        currentUser: {
          name: "Christopher",
          email: "admin@potokuadrat.local",
          role: "admin",
        },
      }),
    );

    // Unified Settings tabs with distinct Admin-only tab styling
    expect(markup).not.toContain("settings-subnav");
    expect(markup).toContain("General");
    expect(markup).toContain("My Account");
    expect(markup).toContain("Integrations");
    expect(markup).toContain("Account Management");
    expect(markup).toContain("Audit log");
    expect(markup).toContain("ui-tab-admin");
    expect(markup).not.toContain("Team &amp; Roles");

    // 7B upload-only logo (no external URL text input) & preview chips
    expect(markup).not.toContain("https://example.com/logo.png");
    expect(markup).toContain("550e8400-e29b-41d4-a716-446655440000.png");
    expect(markup).toContain("Replace logo");
    expect(markup).toContain(">Clear<");
    expect(markup).toContain("Primary action");

    // O8 Analytics retention panel
    expect(markup).toContain("18 months");
    expect(markup).toContain("ANALYTICS_RETENTION_MONTHS");
    expect(markup).toContain("zero third-party cookies");
    expect(markup).toContain("view_events");
    expect(markup).toContain("download_events");
    expect(markup).toContain("audit_events");

    // O8 Drive summary block switching to Integrations tab
    expect(markup).toContain("Open Integrations →");
    expect(markup).toContain("potokuadrat@project.iam.gserviceaccount.com");
    expect(markup).toContain("Connected (6 folders visible)");

    // #114 GPS/EXIF warning banner rendered whenever stripMetadata is disabled
    expect(markup).toContain("EXIF &amp; GPS metadata will remain in thumbnails");
    expect(markup).toContain("GPS coordinates");
    expect(markup).toContain("View audit log");

    // Custom accent uses a swatch button; its picker stays collapsed for presets.
    expect(markup).toContain("Custom hex color");
    expect(markup).not.toContain("settings-custom-picker");
  });

  it("opens the custom accent picker when the saved accent is not a preset", () => {
    const markup = renderToStaticMarkup(
      createElement(SettingsForm, {
        initialSettings: sampleSettings({ accent: "#123abc" }),
        driveStatus: sampleDriveStatus(),
        currentUser: { name: "Christopher", email: "admin@potokuadrat.local", role: "admin" },
      }),
    );

    expect(markup).toContain("settings-custom-picker");
    expect(markup).toContain('value="#123abc"');
  });
});
