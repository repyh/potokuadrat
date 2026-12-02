"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LuImages,
  LuLayoutDashboard,
  LuSettings,
  LuShare2,
} from "react-icons/lu";

import { toBrandCssVars } from "@/contracts/branding";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui";
import type { UserRole } from "@/contracts/team";

import "./shell-parity.css";

export interface AdminShellProps {
  organizationName: string;
  brandLogo?: string | null;
  brandAccent?: string | null;
  userName: string;
  userEmail: string;
  userRole?: UserRole;
  signOutAction: () => Promise<void>;
  children?: ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Overview", exact: true, adminOnly: false, Icon: LuLayoutDashboard },
  { href: "/admin/albums", label: "Albums", exact: false, adminOnly: false, Icon: LuImages },
  { href: "/admin/shares", label: "Shares", exact: false, adminOnly: false, Icon: LuShare2 },
  { href: "/admin/settings", label: "Settings", exact: false, adminOnly: true, Icon: LuSettings },
] as const;

function formatRoleLabel(role: UserRole): string {
  return role === "admin" ? "Admin" : "Member";
}

export function AdminShell({
  organizationName,
  brandLogo = null,
  brandAccent = null,
  userName,
  userEmail,
  userRole = "admin",
  signOutAction,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const brandStyle = toBrandCssVars(brandAccent) as CSSProperties | undefined;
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
      <a href="#admin-main-content" className="ui-skip-link">
        Skip to main content
      </a>
      <aside className="admin-spine" aria-label="Organizer navigation">
        <div className="admin-spine-top">
          <Link href="/admin" className="admin-spine-brand">
            <BrandMark title={organizationName} logo={brandLogo} />
            <span className="admin-spine-org">{organizationName}</span>
          </Link>

          <nav className="admin-spine-nav" aria-label="Admin sections">
            {visibleNavItems.map((item) => {
              const { Icon } = item;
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
                  <Icon className="admin-spine-icon" aria-hidden="true" />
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

      <main id="admin-main-content" tabIndex={-1} className="admin-main">
        <div className="admin-workspace">{children}</div>
      </main>
    </div>
  );
}
