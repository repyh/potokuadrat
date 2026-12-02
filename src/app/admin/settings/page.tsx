import type { Metadata } from "next";
import { connection } from "next/server";

import { SettingsForm } from "@/features/admin/settings-form";
import { getAuditRetentionMonths } from "@/server/audit/retention";
import { getAuditService } from "@/server/audit/runtime";
import { requireAdmin } from "@/server/auth/session";
import { getDriveOverview } from "@/server/drive/overview";
import { isSmtpConfigured } from "@/server/mail/config";
import { getOrganizationService } from "@/server/organizations/runtime";
import { getTeamService } from "@/server/team/runtime";

export const metadata: Metadata = {
  title: "Settings",
};

export const instant = false;

const VALID_TABS = new Set([
  "general",
  "account",
  "integrations",
  "account-management",
  "audit-log",
]);

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await connection();
  const [session, params] = await Promise.all([requireAdmin(), searchParams]);
  const [initialSettings, driveOverview, teamOverview, auditPage] = await Promise.all([
    getOrganizationService().get(),
    getDriveOverview(),
    getTeamService().overview(),
    getAuditService().query({ range: "30d", page: 1, limit: 25 }),
  ]);

  const initialTab = params.tab && VALID_TABS.has(params.tab) ? params.tab : "general";
  const auditRetentionMonths = process.env.AUDIT_RETENTION_MONTHS?.trim()
    ? getAuditRetentionMonths()
    : initialSettings.analyticsRetentionMonths;

  const now = new Date().getTime();

  return (
    <SettingsForm
      initialSettings={initialSettings}
      driveStatus={driveOverview.status}
      serviceAccountEmail={driveOverview.serviceAccountEmail}
      currentUser={{
        name: session.user.name,
        email: session.user.email,
        role: session.user.role,
      }}
      initialTab={initialTab}
      driveOverview={{
        folders: driveOverview.folders,
        foldersError: driveOverview.foldersError,
      }}
      teamOverview={teamOverview}
      currentUserId={session.user.id}
      smtpConfigured={isSmtpConfigured()}
      auditPage={auditPage}
      auditRetentionMonths={auditRetentionMonths}
      now={now}
    />
  );
}
