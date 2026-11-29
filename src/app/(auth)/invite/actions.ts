"use server";

import { redirect } from "next/navigation";

import { getAuth } from "@/server/auth/auth";
import {
  TeamConflictError,
  TeamInvitationError,
  TeamValidationError,
} from "@/server/team/service";
import { getTeamService } from "@/server/team/runtime";
import { acceptInvitationSchema } from "@/server/team/validation";

export interface AcceptInviteState {
  error?: string;
  fields?: {
    name?: string;
  };
}

export async function acceptInviteAction(
  _state: AcceptInviteState,
  formData: FormData,
): Promise<AcceptInviteState> {
  const rawName = typeof formData.get("name") === "string" ? String(formData.get("name")).trim() : "";
  const parsed = acceptInvitationSchema.safeParse({
    token: formData.get("token"),
    name: rawName,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check your details and try again.",
      fields: { name: rawName },
    };
  }

  let email: string;
  try {
    const created = await getTeamService().acceptInvitation(parsed.data);
    email = created.email;
  } catch (error) {
    if (
      error instanceof TeamValidationError ||
      error instanceof TeamInvitationError ||
      error instanceof TeamConflictError
    ) {
      return {
        error: error.message,
        fields: { name: rawName },
      };
    }
    console.error("[invite] account activation failed:", error);
    return {
      error: "Could not activate your account. Try again.",
      fields: { name: rawName },
    };
  }

  try {
    await getAuth().api.signInEmail({
      body: {
        email,
        password: parsed.data.password,
      },
      returnHeaders: true,
    });
  } catch {
    redirect("/login");
  }

  redirect("/admin");
}
