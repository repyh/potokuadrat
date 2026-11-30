import type { Metadata } from "next";
import { connection } from "next/server";

import { UsersManagementView } from "@/features/admin/users-management-view";
import { requireAdmin } from "@/server/auth/session";
import { isSmtpConfigured } from "@/server/mail/config";
import { getTeamService } from "@/server/team/runtime";

export const metadata: Metadata = {
  title: "Users & roles — Potokuadrat",
};

export const instant = false;

export default async function AdminSettingsUsersPage() {
  await connection();
  const session = await requireAdmin();
  const overview = await getTeamService().overview();

  return (
    <UsersManagementView
      initialOverview={overview}
      currentUserId={session.user.id}
      smtpConfigured={isSmtpConfigured()}
      now={new Date().getTime()}
    />
  );
}
