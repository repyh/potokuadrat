import { connection } from "next/server";
import type { CSSProperties, ReactNode } from "react";

import { toBrandCssVars } from "@/contracts/branding";
import { getDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";

import "./auth-wireframe.css";

export const instant = false;

export default async function AuthLayout({ children }: { children: ReactNode }) {
  await connection();

  let brandAccent: string | null = null;
  try {
    const [organization] = await getDb()
      .select({ accent: organizations.accent })
      .from(organizations)
      .limit(1);
    brandAccent = organization?.accent ?? null;
  } catch (error) {
    console.error("[auth] organization accent lookup failed:", error);
  }

  const brandStyle = toBrandCssVars(brandAccent) as CSSProperties | undefined;

  return (
    <main className="auth-shell" style={brandStyle}>
      {children}
    </main>
  );
}
