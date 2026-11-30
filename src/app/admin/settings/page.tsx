import type { Metadata } from "next";
import { connection } from "next/server";

import { SettingsForm } from "@/features/admin/settings-form";
import { requireAdmin } from "@/server/auth/session";
import { loadServiceAccount } from "@/server/drive/config";
import { checkDriveStatus } from "@/server/drive/status";
import { getOrganizationService } from "@/server/organizations/runtime";

export const metadata: Metadata = {
  title: "Settings — Potokuadrat",
};

export const instant = false;

async function resolveServiceAccountEmail(): Promise<string | null> {
  const keyFile = process.env.GOOGLE_DRIVE_KEY_FILE?.trim();
  if (!keyFile) {
    return null;
  }

  try {
    const account = await loadServiceAccount(keyFile);
    return account.client_email;
  } catch {
    return null;
  }
}

export default async function AdminSettingsPage() {
  await connection();
  const session = await requireAdmin();
  const [initialSettings, driveStatus, serviceAccountEmail] = await Promise.all([
    getOrganizationService().get(),
    checkDriveStatus(),
    resolveServiceAccountEmail(),
  ]);

  return (
    <SettingsForm
      initialSettings={initialSettings}
      driveStatus={driveStatus}
      serviceAccountEmail={serviceAccountEmail}
      currentUser={{
        name: session.user.name,
        email: session.user.email,
        role: session.user.role,
      }}
    />
  );
}
