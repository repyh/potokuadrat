"use server";

import type {
  DriveStatus,
  OrganizationSettingsInput,
  OrganizationSettingsResponse,
} from "@/contracts/admin";
import type { ActionResult } from "@/contracts/actions";
import { getAuthenticatedSession } from "@/server/auth/api";
import type { AppSession } from "@/server/auth/session";
import { checkDriveStatus } from "@/server/drive/status";
import { getOrganizationService } from "@/server/organizations/runtime";
import { organizationSettingsSchema } from "@/server/organizations/validation";

const UNAUTHORIZED: ActionResult<never> = {
  ok: false,
  error: "Unauthorized.",
  code: "unauthorized",
};

const FORBIDDEN: ActionResult<never> = {
  ok: false,
  error: "Forbidden.",
  code: "forbidden",
};

type AdminActionAuth =
  | { ok: true; session: AppSession }
  | { ok: false; denied: ActionResult<never> };

async function requireAdminAction(): Promise<AdminActionAuth> {
  const session = await getAuthenticatedSession();
  if (!session) {
    return { ok: false, denied: UNAUTHORIZED };
  }
  if (session.user.role !== "admin") {
    return { ok: false, denied: FORBIDDEN };
  }
  return { ok: true, session };
}

export async function getOrganizationSettingsAction(): Promise<
  ActionResult<OrganizationSettingsResponse>
> {
  const auth = await requireAdminAction();
  if (!auth.ok) {
    return auth.denied;
  }

  try {
    const settings = await getOrganizationService().get();
    return { ok: true, data: { settings } };
  } catch (error) {
    console.error("[admin] reading organization settings failed:", error);
    return { ok: false, error: "Could not load settings.", code: "internal" };
  }
}

export async function updateOrganizationSettingsAction(
  input: OrganizationSettingsInput,
): Promise<ActionResult<OrganizationSettingsResponse>> {
  const auth = await requireAdminAction();
  if (!auth.ok) {
    return auth.denied;
  }

  const parsed = organizationSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the settings and try again.",
      code: "validation",
    };
  }

  try {
    const settings = await getOrganizationService().update(parsed.data, {
      userId: auth.session.user.id,
      email: auth.session.user.email,
    });
    return { ok: true, data: { settings } };
  } catch (error) {
    console.error("[admin] updating organization settings failed:", error);
    return { ok: false, error: "Could not save settings.", code: "internal" };
  }
}

export async function getDriveStatusAction(): Promise<ActionResult<DriveStatus>> {
  const auth = await requireAdminAction();
  if (!auth.ok) {
    return auth.denied;
  }

  return { ok: true, data: await checkDriveStatus() };
}
