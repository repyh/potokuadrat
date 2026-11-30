"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { toBrandCssVars } from "@/contracts/branding";
import { Button } from "@/components/ui";
import type { UserRole } from "@/contracts/team";

import "./shell-parity.css";

export interface AdminShellProps {
  organizationName: string;
  brandAccent?: string | null;
  userName: string;
  userEmail: string;
  userRole?: UserRole;
  signOutAction: () => Promise<void>;
  children?: ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Overview", exact: true, adminOnly: false },
  { href: "/admin/albums", label: "Albums", exact: false, adminOnly: false },
  { href: "/admin/shares", label: "Shares", exact: false, adminOnly: false },
  { href: "/admin/drive", label: "Drive", exact: false, adminOnly: true },
  { href: "/admin/settings", label: "Settings", exact: false, adminOnly: true },
] as const;

function formatRoleLabel(role: UserRole): string {
  return role === "admin" ? "Admin" : "Member";
}

export function AdminShell({
  organizationName,
  brandAccent = null,
  userName,
  userEmail,
  userRole = "admin",
  signOutAction,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const brandStyle = toBrandCssVars(brandAccent) as CSSProperties | undefined;
  const orgInitial = organizationName.trim().charAt(0).toUpperCase() || "P";
  const userInitial =
    userName.trim().charAt(0).toUpperCase() ||
    userEmail.trim().charAt(0).toUpperCase() ||
    "U";
  const roleLabel = formatRoleLabel(userRole);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || userRole === "admin",
  );

  return (
    <div className="admin-shell" style={brandStyle}>
      <aside className="admin-spine" aria-label="Organizer navigation">
        <div className="admin-spine-top">
          <Link href="/admin" className="admin-spine-brand">
            <span className="brand-stamp" aria-hidden="true">
              {orgInitial}
            </span>
            <span className="admin-spine-org">{organizationName}</span>
          </Link>

          <nav className="admin-spine-nav" aria-label="Admin sections">
            {visibleNavItems.map((item) => {
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`admin-spine-link ${isActive ? "is-active" : ""}`.trim()}
                >
                  <span className="admin-spine-marker" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="admin-spine-foot">
          <div className="admin-spine-profile">
            <span className="admin-spine-avatar" aria-hidden="true">
              {userInitial}
            </span>
            <div className="admin-spine-user">
              <div className="admin-spine-identity">
                <strong className="admin-spine-username">{userName}</strong>
                <span className="admin-spine-role" data-role={userRole}>
                  {roleLabel}
                </span>
              </div>
              <span className="admin-spine-email">{userEmail}</span>
            </div>
          </div>

          <form action={signOutAction}>
            <Button type="submit" variant="secondary" size="sm" className="admin-signout-btn">
              Sign out
            </Button>
          </form>
        </div>
      </aside>

      <main className="admin-main">
        <div className="admin-workspace">{children}</div>
      </main>
    </div>
  );
}
