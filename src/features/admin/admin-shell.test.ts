import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
}));

import { AdminShell } from "./admin-shell";

async function noopSignOut() {}

describe("AdminShell", () => {
  it("renders circular user initial avatar, Admin role badge, and email by default", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminShell,
        {
          organizationName: "Atelier Kusuma",
          userName: "Christopher",
          userEmail: "admin@potokuadrat.local",
          signOutAction: noopSignOut,
        },
        createElement("div", null, "Overview body"),
      ),
    );

    expect(markup).toContain('class="admin-spine-avatar"');
    expect(markup).toContain(">C<");
    expect(markup).toContain('data-role="admin"');
    expect(markup).toContain(">Admin<");
    expect(markup).toContain("admin@potokuadrat.local");
    expect(markup).not.toContain("/admin/drive");
    expect(markup).toContain("/admin/settings");
  });

  it("renders Member role badge and hides admin-only links for members", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminShell,
        {
          organizationName: "Atelier Kusuma",
          userName: "Ada Lovelace",
          userEmail: "ada@potokuadrat.local",
          userRole: "member",
          signOutAction: noopSignOut,
        },
        createElement("div", null, "Overview body"),
      ),
    );

    expect(markup).toContain('class="admin-spine-avatar"');
    expect(markup).toContain(">A<");
    expect(markup).toContain('data-role="member"');
    expect(markup).toContain(">Member<");
    expect(markup).toContain("ada@potokuadrat.local");
    expect(markup).not.toContain("/admin/drive");
    expect(markup).not.toContain("/admin/settings");
  });

  it("renders the uploaded organization logo instead of the initial mark", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminShell,
        {
          organizationName: "Atelier Kusuma",
          brandLogo: "/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png",
          userName: "Christopher",
          userEmail: "admin@potokuadrat.local",
          signOutAction: noopSignOut,
        },
        createElement("div", null, "Overview body"),
      ),
    );

    expect(markup).toContain("brand-stamp--logo");
    expect(markup).toContain(
      'src="/api/branding/logo/550e8400-e29b-41d4-a716-446655440000.png"',
    );
  });

  it("injects derived --brand-* CSS custom properties when brandAccent is configured", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminShell,
        {
          organizationName: "Atelier Kusuma",
          brandAccent: "#2e6bc4",
          userName: "Christopher",
          userEmail: "admin@potokuadrat.local",
          signOutAction: noopSignOut,
        },
        createElement("div", null, "Overview body"),
      ),
    );

    expect(markup).toContain("--brand-accent:#2e6bc4");
    expect(markup).toContain("--brand-ink:");
    expect(markup).toContain("--brand-ground:");
    expect(markup).toContain("--brand-surface:");
    expect(markup).toContain("--brand-accent-ink:");
  });

  it("renders a skip link targeting the main admin workspace landmark", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminShell,
        {
          organizationName: "Atelier Kusuma",
          userName: "Christopher",
          userEmail: "admin@potokuadrat.local",
          signOutAction: noopSignOut,
        },
        createElement("div", null, "Overview body"),
      ),
    );

    expect(markup).toContain('href="#admin-main-content"');
    expect(markup).toContain('id="admin-main-content"');
    expect(markup).toContain('class="admin-spine-icon"');
    expect(markup).not.toContain("admin-spine-marker");
  });
});
