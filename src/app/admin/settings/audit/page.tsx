import type { Metadata } from "next";
import { connection } from "next/server";

import { AuditLogView } from "@/features/admin/audit-log-view";
import { getAuditRetentionMonths } from "@/server/audit/retention";
import { getAuditService } from "@/server/audit/runtime";
import { requireAdmin } from "@/server/auth/session";
import { getOrganizationService } from "@/server/organizations/runtime";

export const metadata: Metadata = {
  title: "Audit log — Potokuadrat",
};

export const instant = false;

export default async function AdminSettingsAuditPage() {
  await connection();
  await requireAdmin();

  const [initialPage, organization] = await Promise.all([
    getAuditService().query({ range: "30d", page: 1, limit: 25 }),
    getOrganizationService().get(),
  ]);

  const initialRetentionMonths = process.env.AUDIT_RETENTION_MONTHS?.trim()
    ? getAuditRetentionMonths()
    : organization.analyticsRetentionMonths;

  return (
    <AuditLogView
      initialPage={initialPage}
      initialRetentionMonths={initialRetentionMonths}
    />
  );
}
