import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { DriveStatus, OrganizationSettings } from "@/contracts/admin";
import type { AuditEventSummary, AuditLogPage } from "@/contracts/audit";
import SettingsAuditLoading from "@/app/admin/settings/audit/loading";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/app/admin/settings/actions", () => ({
  getDriveStatusAction: vi.fn(),
  updateOrganizationSettingsAction: vi.fn(),
}));

import {
  AUDIT_PAGE_SIZE,
  buildAuditApiUrl,
  buildAuditExportUrl,
  formatAuditAction,
  formatAuditActor,
  formatAuditAffectedCount,
  formatAuditCategory,
  formatAuditCountLabel,
  formatAuditRetentionCopy,
  formatAuditScope,
  formatAuditTarget,
  formatAuditTimeFull,
  formatAuditTimeTable,
  formatAuditValue,
  getAuditPagination,
  isPrivacyExposureChange,
  serializeAuditEntryForCopy,
  toAuditLogQuery,
} from "./audit-log";
import { AuditLogView } from "./audit-log-view";
import { SettingsForm } from "./settings-form";

function sampleEvent(overrides: Partial<AuditEventSummary> = {}): AuditEventSummary {
  return {
    id: "evt-12345678-aaaa-4bbb-8ccc-111111111111",
    createdAt: "2026-11-30T14:22:05.000Z",
    actorUserId: "user-admin-1",
    actorEmail: "christopher@studio.com",
    category: "privacy",
    action: "organization.strip_metadata.updated",
    targetType: "organization",
    targetId: "org-1",
    targetLabel: "Atelier Kusuma",
    scope: "organization",
    beforeValue: "enabled",
    afterValue: "disabled",
    affectedCount: 27,
    ...overrides,
  };
}

function sampleSettings(
  overrides: Partial<OrganizationSettings> = {},
): OrganizationSettings {
  return {
    name: "Atelier Kusuma",
    title: "Atelier Kusuma",
    logo: null,
    accent: "#d9ef63",
    footerEnabled: true,
    stripMetadata: true,
    analyticsRetentionMonths: 12,
    updatedAt: "2026-11-30T12:00:00.000Z",
    ...overrides,
  };
}

const SAMPLE_DRIVE: DriveStatus = {
  state: "reachable",
  message: "Connected.",
  folderCount: 4,
  checkedAt: "2026-11-30T12:00:00.000Z",
};

describe("audit-log query & export URL helpers", () => {
  it("builds /api/admin/audit URLs omitting category when 'all' and clamping bounds", () => {
    expect(
      buildAuditApiUrl({ category: "all", range: "30d", page: 1, limit: 25 }),
    ).toBe("/api/admin/audit?range=30d&page=1&limit=25");

    expect(
      buildAuditApiUrl({ category: "privacy", range: "7d", page: 3, limit: 50 }),
    ).toBe("/api/admin/audit?category=privacy&range=7d&page=3&limit=50");

    expect(
      buildAuditApiUrl({ category: "share_access", range: "all", page: 0, limit: 500 }),
    ).toBe("/api/admin/audit?category=share_access&range=all&page=1&limit=100");
  });

  it("builds /api/admin/audit/export URLs with active category and range", () => {
    expect(buildAuditExportUrl({ category: "all", range: "30d" })).toBe(
      "/api/admin/audit/export?range=30d",
    );
    expect(buildAuditExportUrl({ category: "users", range: "90d" })).toBe(
      "/api/admin/audit/export?category=users&range=90d",
    );
    expect(buildAuditExportUrl({ category: "privacy", range: "all" })).toBe(
      "/api/admin/audit/export?category=privacy&range=all",
    );
  });

  it("converts filter state to AuditLogQuery cleanly", () => {
    expect(toAuditLogQuery({ category: "all", range: "30d" })).toEqual({
      category: undefined,
      range: "30d",
      page: 1,
      limit: AUDIT_PAGE_SIZE,
    });
    expect(
      toAuditLogQuery({ category: "share_access", range: "7d", page: 2, limit: 10 }),
    ).toEqual({
      category: "share_access",
      range: "7d",
      page: 2,
      limit: 10,
    });
  });
});

describe("audit-log display formatters & copy serializer", () => {
  it("formats categories, actors, actions, targets, and scopes into concise labels", () => {
    expect(formatAuditCategory("privacy")).toBe("Privacy");
    expect(formatAuditCategory("share_access")).toBe("Share access");
    expect(formatAuditCategory("users")).toBe("Users");

    expect(formatAuditActor("christopher@studio.com")).toBe("christopher@studio.com");
    expect(formatAuditActor("system")).toBe("System");
    expect(formatAuditActor("   ")).toBe("System");

    expect(
      formatAuditAction({
        action: "organization.strip_metadata.updated",
        beforeValue: "enabled",
        afterValue: "disabled",
      }),
    ).toBe("Disabled EXIF stripping");
    expect(
      formatAuditAction({
        action: "organization.strip_metadata.updated",
        beforeValue: "disabled",
        afterValue: "enabled",
      }),
    ).toBe("Enabled EXIF stripping");
    expect(
      formatAuditAction({
        action: "share.strip_metadata.updated",
        beforeValue: "disabled",
        afterValue: "inherit",
      }),
    ).toBe("Reset share EXIF stripping");
    expect(
      formatAuditAction({
        action: "share.revoked",
        beforeValue: "active",
        afterValue: "revoked",
      }),
    ).toBe("Revoked share");
    expect(
      formatAuditAction({
        action: "user.role.updated",
        beforeValue: "member",
        afterValue: "admin",
      }),
    ).toBe("Changed user role");
    expect(
      formatAuditAction({
        action: "custom.policy_check",
        beforeValue: null,
        afterValue: null,
      }),
    ).toBe("Custom policy check");

    expect(formatAuditTarget({ targetType: "share", targetLabel: "autumn-2026" })).toBe(
      "/s/autumn-2026",
    );
    expect(
      formatAuditTarget({ targetType: "share", targetLabel: "/s/already-prefixed" }),
    ).toBe("/s/already-prefixed");
    expect(
      formatAuditTarget({ targetType: "organization", targetLabel: "Atelier Kusuma" }),
    ).toBe("Atelier Kusuma");

    expect(formatAuditScope({ scope: "organization", targetType: "organization" })).toBe(
      "Organization default",
    );
    expect(formatAuditScope({ scope: "share", targetType: "share" })).toBe(
      "Single share",
    );
    expect(formatAuditScope({ scope: "team", targetType: "invitation" })).toBe(
      "Team & invitations",
    );
    expect(formatAuditScope({ scope: null, targetType: "user" })).toBe("User account");
  });

  it("formats before/after values, privacy exposure flag, affected counts, and UTC timestamps", () => {
    expect(
      formatAuditValue("enabled", "organization.strip_metadata.updated"),
    ).toBe("Strip ON");
    expect(
      formatAuditValue("disabled", "organization.strip_metadata.updated"),
    ).toBe("Strip OFF");
    expect(
      formatAuditValue("inherit", "share.strip_metadata.updated"),
    ).toBe("Inherit org");
    expect(formatAuditValue("admin", "user.role.updated")).toBe("Admin");
    expect(formatAuditValue("password_reset", "user.password.reset")).toBe(
      "Password reset",
    );
    expect(formatAuditValue(null)).toBeNull();
    expect(formatAuditValue("  ")).toBeNull();

    expect(
      isPrivacyExposureChange({
        action: "organization.strip_metadata.updated",
        afterValue: "disabled",
      }),
    ).toBe(true);
    expect(
      isPrivacyExposureChange({
        action: "organization.strip_metadata.updated",
        afterValue: "enabled",
      }),
    ).toBe(false);

    expect(
      formatAuditAffectedCount({
        affectedCount: 27,
        targetType: "organization",
        scope: "organization",
      }),
    ).toBe("27 shares affected");
    expect(
      formatAuditAffectedCount({
        affectedCount: 1,
        targetType: "share",
        scope: "share",
      }),
    ).toBe("1 share affected");
    expect(
      formatAuditAffectedCount({
        affectedCount: 1,
        targetType: "user",
        scope: "user",
      }),
    ).toBe("1 account affected");
    expect(
      formatAuditAffectedCount({
        affectedCount: null,
        targetType: "share",
        scope: "share",
      }),
    ).toBeNull();

    expect(formatAuditTimeTable("2026-11-30T14:22:05.000Z")).toBe("Nov 30, 14:22 UTC");
    expect(formatAuditTimeTable("not-a-date")).toBe("—");
    expect(formatAuditTimeFull("2026-11-30T14:22:05.000Z")).toBe(
      "Nov 30, 2026, 14:22:05 UTC",
    );

    expect(formatAuditRetentionCopy(18)).toContain("18 months");
    expect(formatAuditCountLabel(0)).toBe("0 events");
    expect(formatAuditCountLabel(1)).toBe("1 event");
    expect(formatAuditCountLabel(1240)).toBe("1,240 events");
  });

  it("computes pagination bounds safely across empty, middle, and clamped pages", () => {
    expect(getAuditPagination(1, 25, 0)).toEqual({
      clampedPage: 1,
      totalPages: 1,
      start: 0,
      end: 0,
      hasPrev: false,
      hasNext: false,
    });

    expect(getAuditPagination(1, 25, 12)).toEqual({
      clampedPage: 1,
      totalPages: 1,
      start: 1,
      end: 12,
      hasPrev: false,
      hasNext: false,
    });

    expect(getAuditPagination(2, 25, 60)).toEqual({
      clampedPage: 2,
      totalPages: 3,
      start: 26,
      end: 50,
      hasPrev: true,
      hasNext: true,
    });

    expect(getAuditPagination(99, 25, 60)).toEqual({
      clampedPage: 3,
      totalPages: 3,
      start: 51,
      end: 60,
      hasPrev: true,
      hasNext: false,
    });
  });

  it("serializes audit entries into copyable plain text including diff and affected lines", () => {
    const text = serializeAuditEntryForCopy(sampleEvent());
    expect(text).toContain("Audit entry: evt-12345678-aaaa-4bbb-8ccc-111111111111");
    expect(text).toContain("Category: Privacy");
    expect(text).toContain(
      "Action: Disabled EXIF stripping (organization.strip_metadata.updated)",
    );
    expect(text).toContain("Actor: christopher@studio.com");
    expect(text).toContain("Target: Atelier Kusuma (organization)");
    expect(text).toContain("Scope: Organization default");
    expect(text).toContain("Before: Strip ON");
    expect(text).toContain("After: Strip OFF");
    expect(text).toContain("Affected: 27 shares affected");

    const minimal = serializeAuditEntryForCopy(
      sampleEvent({
        beforeValue: null,
        afterValue: "admin",
        affectedCount: null,
        category: "users",
        action: "user.invited",
        targetType: "invitation",
        targetLabel: "dewi@studio.com",
        scope: "team",
      }),
    );
    expect(minimal).not.toContain("Before:");
    expect(minimal).toContain("After: Admin");
    expect(minimal).not.toContain("Affected:");
  });
});

describe("O8 SettingsForm privacy warning & O13 AuditLogView SSR markup", () => {
  it("shows the GPS/EXIF warning and audit log link in SettingsForm only when stripMetadata is false", () => {
    const disabledMarkup = renderToStaticMarkup(
      createElement(SettingsForm, {
        initialSettings: sampleSettings({ stripMetadata: false }),
        driveStatus: SAMPLE_DRIVE,
        currentUser: {
          name: "Christopher",
          email: "christopher@studio.com",
          role: "admin",
        },
      }),
    );

    expect(disabledMarkup).toContain("ui-alert-warning");
    expect(disabledMarkup).toContain("EXIF &amp; GPS metadata will remain in thumbnails");
    expect(disabledMarkup).toContain("camera metadata, author fields, and GPS coordinates");
    expect(disabledMarkup).toContain("Original files on Google Drive remain untouched");
    expect(disabledMarkup).toContain('href="/admin/settings/audit"');
    expect(disabledMarkup).toContain("View audit log");

    const enabledMarkup = renderToStaticMarkup(
      createElement(SettingsForm, {
        initialSettings: sampleSettings({ stripMetadata: true }),
        driveStatus: SAMPLE_DRIVE,
        currentUser: {
          name: "Christopher",
          email: "christopher@studio.com",
          role: "admin",
        },
      }),
    );

    expect(enabledMarkup).not.toContain("EXIF &amp; GPS metadata will remain in thumbnails");
    expect(enabledMarkup).not.toContain("View audit log");
  });

  it("renders O13 AuditLogView header, subnav, filters, table, inspector, and pagination", () => {
    const initialPage: AuditLogPage = {
      events: [
        sampleEvent(),
        sampleEvent({
          id: "evt-22222222-aaaa-4bbb-8ccc-222222222222",
          createdAt: "2026-11-29T09:15:00.000Z",
          actorEmail: "nadia@studio.com",
          category: "share_access",
          action: "share.revoked",
          targetType: "share",
          targetLabel: "autumn-wedding-2026",
          scope: "share",
          beforeValue: "active",
          afterValue: "revoked",
          affectedCount: 1,
        }),
      ],
      total: 42,
      page: 1,
      limit: 25,
    };

    const markup = renderToStaticMarkup(
      createElement(AuditLogView, {
        initialPage,
        initialRetentionMonths: 18,
      }),
    );

    expect(markup).toContain(">Audit log</h1>");
    expect(markup).toContain("Retained for 18 months.");
    expect(markup).toContain('href="/api/admin/audit/export?range=30d"');
    expect(markup).toContain("Export CSV");

    // Sibling Settings sub-navigation
    expect(markup).toContain('href="/admin/settings"');
    expect(markup).toContain("Branding &amp; Delivery");
    expect(markup).toContain('href="/admin/settings/users"');
    expect(markup).toContain('href="/admin/settings/audit"');
    expect(markup).toContain('aria-current="page"');

    // Toolbar filters & date-window selector
    expect(markup).toContain(">All</button>");
    expect(markup).toContain(">Privacy</button>");
    expect(markup).toContain(">Share access</button>");
    expect(markup).toContain(">Users</button>");
    expect(markup).toContain("Last 7 days");
    expect(markup).toContain("Last 30 days");
    expect(markup).toContain("Last 90 days");
    expect(markup).toContain("All time");
    expect(markup).toContain("42 events");

    // Ruled table & selected row
    expect(markup).toContain(">Time</th>");
    expect(markup).toContain(">Actor</th>");
    expect(markup).toContain(">Action</th>");
    expect(markup).toContain(">Target</th>");
    expect(markup).toContain("Disabled EXIF stripping");
    expect(markup).toContain("/s/autumn-wedding-2026");

    // Right-hand CHANGE DETAIL inspector
    expect(markup).toContain("Change detail");
    expect(markup).toContain("Before ·");
    expect(markup).toContain("Strip ON");
    expect(markup).toContain("After ·");
    expect(markup).toContain("Strip OFF");
    expect(markup).toContain("27 shares affected");
    expect(markup).toContain("Copy entry");

    // Pagination when total > events.length
    expect(markup).toContain("Showing 1–25 of 42");
    expect(markup).toContain(">Previous</span>");
    expect(markup).toContain(">Next</span>");
  });

  it("renders empty state and loading skeleton cleanly", () => {
    const emptyMarkup = renderToStaticMarkup(
      createElement(AuditLogView, {
        initialPage: { events: [], total: 0, page: 1, limit: 25 },
        initialRetentionMonths: 12,
      }),
    );

    expect(emptyMarkup).toContain("No audit events match this view");
    expect(emptyMarkup).toContain("0 events");
    expect(emptyMarkup).toContain("Select an audit entry");
    expect(emptyMarkup).not.toContain("Showing ");

    const loadingMarkup = renderToStaticMarkup(createElement(SettingsAuditLoading));
    expect(loadingMarkup).toContain('aria-busy="true"');
    expect(loadingMarkup).toContain("Loading audit log");
  });
});
