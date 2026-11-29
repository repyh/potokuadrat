"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { getAuth } from "@/server/auth/auth";

export interface LoginState {
  error?: string;
  fields?: {
    email?: string;
  };
}

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const REDIRECT_BASE = "http://internal";

/**
 * Only same-origin paths may be used as a post-login destination. Parsing with a
 * base URL rejects protocol-relative, absolute, and backslash-smuggled targets,
 * which a prefix check alone misses.
 */
function safeRedirectPath(raw: FormDataEntryValue | null): string {
  if (typeof raw !== "string") {
    return "/admin";
  }
  const candidate = raw.trim();
  if (!candidate.startsWith("/")) {
    return "/admin";
  }
  try {
    const target = new URL(candidate, REDIRECT_BASE);
    if (target.origin !== REDIRECT_BASE || target.pathname.startsWith("//")) {
      return "/admin";
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return "/admin";
  }
}

export async function loginAction(
  _state: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const rawEmail = typeof formData.get("email") === "string" ? String(formData.get("email")).trim() : "";
  const parsed = loginSchema.safeParse({
    email: rawEmail,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: "Enter your email and password.",
      fields: { email: rawEmail },
    };
  }

  try {
    await getAuth().api.signInEmail({
      body: {
        email: parsed.data.email.toLowerCase(),
        password: parsed.data.password,
      },
      returnHeaders: true,
    });
  } catch {
    // Same message for unknown email, wrong password, disabled account, and rate limiting.
    return {
      error: "Invalid email or password.",
      fields: { email: parsed.data.email },
    };
  }

  redirect(safeRedirectPath(formData.get("redirectTo")));
}
