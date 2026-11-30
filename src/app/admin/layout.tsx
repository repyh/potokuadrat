import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { AdminShell } from "@/features/admin/admin-shell";
import { requireUser } from "@/server/auth/session";
import {
  getOrganizationBrand,
  organizationBrandTitle,
} from "@/server/organizations/brand";

import { signOutAction } from "./actions";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const brandTitle = organizationBrandTitle(await getOrganizationBrand());
  return {
    title: {
      default: brandTitle,
      template: `%s — ${brandTitle}`,
    },
  };
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Auth-gated: skip prerendering entirely and resolve the session per request.
  await connection();
  const session = await requireUser();
  const brand = await getOrganizationBrand();

  return (
    <AdminShell
      organizationName={organizationBrandTitle(brand)}
      brandLogo={brand?.logo ?? null}
      brandAccent={brand?.accent ?? null}
      userName={session.user.name}
      userEmail={session.user.email}
      userRole={session.user.role}
      signOutAction={signOutAction}
    >
      {children}
    </AdminShell>
  );
}
