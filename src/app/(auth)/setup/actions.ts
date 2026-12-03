"use server";

import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { count, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";

import { checkAccentContrast, isLocalBrandingLogoPath } from "@/contracts/branding";
import { getAuth } from "@/server/auth/auth";
import { getDb } from "@/server/db/client";
import { organizations, users } from "@/server/db/schema";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function brandingDir(): string {
  return process.env.BRANDING_DIR?.trim() || path.join(process.cwd(), ".data", "branding");
}

export interface SetupState {
  error?: string;
  fields?: {
    name?: string;
    email?: string;
    organizationName?: string;
    accent?: string;
  };
}

const setupSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80, "Keep the name under 80 characters."),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(12, "Use at least 12 characters.")
    .max(128, "Keep the password under 128 characters."),
  organizationName: z
    .string()
    .trim()
    .min(2, "Enter an organization name.")
    .max(120, "Keep the organization name under 120 characters."),
  accent: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex accent color.")
    .optional(),
});

function extractLogoFile(formData: FormData): File | null {
  const entry = formData.get("logoFile");
  if (!(entry instanceof File)) {
    return null;
  }
  // An untouched file input is serialized by the server-action client as a
  // zero-byte File named "undefined" with type application/octet-stream.
  if (entry.size === 0) {
    return null;
  }
  return entry;
}

export async function setupAction(
  _state: SetupState,
  formData: FormData,
): Promise<SetupState> {
  const accentRaw =
    typeof formData.get("accent") === "string" ? String(formData.get("accent")).trim() : "";

  const rawFields = {
    name: typeof formData.get("name") === "string" ? String(formData.get("name")).trim() : "",
    email: typeof formData.get("email") === "string" ? String(formData.get("email")).trim() : "",
    organizationName:
      typeof formData.get("organizationName") === "string"
        ? String(formData.get("organizationName")).trim()
        : "",
    accent: accentRaw,
  };

  const parsed = setupSchema.safeParse({
    ...rawFields,
    accent: accentRaw || undefined,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the form and try again.",
      fields: rawFields,
    };
  }

  if (parsed.data.accent) {
    const contrast = checkAccentContrast(parsed.data.accent);
    if (!contrast.passes) {
      return {
        error:
          "Choose an accent color with at least 4.5:1 contrast against botanical ink or the paper surface.",
        fields: rawFields,
      };
    }
  }

  const logoFile = extractLogoFile(formData);
  let logoExt: string | null = null;
  if (logoFile) {
    const ext = MIME_TO_EXT[logoFile.type];
    if (!ext) {
      return {
        error: "Use a PNG, JPEG, or WebP logo file.",
        fields: rawFields,
      };
    }
    if (logoFile.size === 0 || logoFile.size > MAX_LOGO_BYTES) {
      return {
        error: "Keep logo images at or under 2 MB.",
        fields: rawFields,
      };
    }
    logoExt = ext;
  }

  const db = getDb();
  const [existingUser] = await db.select({ value: count() }).from(users);
  if (Number(existingUser?.value ?? 0) > 0) {
    return { error: "Setup is already complete. Sign in instead." };
  }

  let logoPath: string | null = null;
  let writtenLogoFilePath: string | null = null;
  if (logoFile && logoExt) {
    const filename = `${randomUUID()}.${logoExt}`;
    const candidatePath = `/api/branding/logo/${filename}`;
    if (!isLocalBrandingLogoPath(candidatePath)) {
      return {
        error: "Could not store the logo file. Try again.",
        fields: rawFields,
      };
    }

    const dir = brandingDir();
    try {
      await mkdir(dir, { recursive: true });
      writtenLogoFilePath = path.join(/*turbopackIgnore: true*/ dir, filename);
      const buffer = Buffer.from(await logoFile.arrayBuffer());
      await writeFile(/*turbopackIgnore: true*/ writtenLogoFilePath, buffer);
    } catch (error) {
      console.error("[setup] logo write failed:", error);
      return {
        error: "Could not store the logo file. Try again.",
        fields: rawFields,
      };
    }
    logoPath = candidatePath;
  }

  const [existingOrganization] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .limit(1);

  let organizationId = existingOrganization?.id;
  if (!organizationId) {
    try {
      const [created] = await db
        .insert(organizations)
        .values({
          name: parsed.data.organizationName,
          title: parsed.data.organizationName,
          accent: parsed.data.accent?.toLowerCase() ?? null,
          logo: logoPath,
        })
        .returning({ id: organizations.id });
      organizationId = created.id;
    } catch {
      if (writtenLogoFilePath) {
        await unlink(writtenLogoFilePath).catch(() => {});
      }
      return {
        error: "Could not save the organization. Check the details and try again.",
        fields: rawFields,
      };
    }
  }

  try {
    const result = await getAuth().api.signUpEmail({
      body: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        password: parsed.data.password,
      },
    });

    await db.update(users).set({ role: "admin" }).where(eq(users.id, result.user.id));
  } catch {
    if (!existingOrganization && organizationId) {
      // Do not leave an organization behind when the admin account failed.
      await db.delete(organizations).where(eq(organizations.id, organizationId));
    }
    if (writtenLogoFilePath) {
      await unlink(writtenLogoFilePath).catch(() => {});
    }
    return {
      error: "Could not create the admin account. Check the details and try again.",
      fields: rawFields,
    };
  }

  redirect("/admin");
}
