import type { Metadata } from "next";
import { connection } from "next/server";
import type { CSSProperties, ReactNode } from "react";

import { toBrandCssVars } from "@/contracts/branding";
import {
  getOrganizationBrand,
  organizationBrandTitle,
} from "@/server/organizations/brand";

import "./auth-wireframe.css";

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

export default async function AuthLayout({ children }: { children: ReactNode }) {
  await connection();
  const brand = await getOrganizationBrand();
  const brandStyle = toBrandCssVars(brand?.accent ?? null) as CSSProperties | undefined;

  return (
    <main className="auth-shell" style={brandStyle}>
      {children}
    </main>
  );
}
