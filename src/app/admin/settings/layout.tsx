import { connection } from "next/server";
import type { ReactNode } from "react";

import { requireAdmin } from "@/server/auth/session";

export const instant = false;

export default async function AdminSettingsLayout({ children }: { children: ReactNode }) {
  await connection();
  await requireAdmin();
  return children;
}
