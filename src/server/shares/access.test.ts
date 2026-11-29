import { describe, expect, it } from "vitest";

import { isShareUnavailable, resolveShareAccess, statusForAccess } from "./access";

const now = new Date("2026-11-15T10:00:00Z");

describe("resolveShareAccess", () => {
  it("opens a public share without proof", () => {
    expect(resolveShareAccess({ mode: "public", expiresAt: null, albumStatus: "ready" }, now)).toBe(
      "ok",
    );
    expect(
      resolveShareAccess({ mode: "public", expiresAt: null, albumStatus: "indexing" }, now),
    ).toBe("ok");
  });

  it("expires at the boundary even when authorized", () => {
    expect(
      resolveShareAccess({ mode: "public", expiresAt: now, albumStatus: "ready" }, now, true),
    ).toBe("expired");
    expect(
      resolveShareAccess(
        { mode: "public", expiresAt: new Date("2026-11-15T10:00:01Z"), albumStatus: "ready" },
        now,
      ),
    ).toBe("ok");
  });

  it("requires proof for password shares", () => {
    expect(
      resolveShareAccess({ mode: "password", expiresAt: null, albumStatus: "ready" }, now),
    ).toBe("password_required");
    expect(
      resolveShareAccess({ mode: "password", expiresAt: null, albumStatus: "ready" }, now, true),
    ).toBe("ok");
  });

  it("requires proof for magic-link shares", () => {
    expect(
      resolveShareAccess({ mode: "magic_link", expiresAt: null, albumStatus: "ready" }, now),
    ).toBe("magic_link_required");
    expect(
      resolveShareAccess({ mode: "magic_link", expiresAt: null, albumStatus: "ready" }, now, true),
    ).toBe("ok");
  });

  it("marks revoked shares unavailable even when authorized or expired", () => {
    const revokedAt = new Date("2026-11-14T10:00:00Z");
    expect(
      resolveShareAccess({ mode: "public", expiresAt: null, revokedAt, albumStatus: "ready" }, now),
    ).toBe("unavailable");
    expect(
      resolveShareAccess(
        { mode: "password", expiresAt: null, revokedAt, albumStatus: "ready" },
        now,
        true,
      ),
    ).toBe("unavailable");
    expect(
      resolveShareAccess(
        {
          mode: "magic_link",
          expiresAt: new Date("2026-11-14T09:00:00Z"),
          revokedAt,
          albumStatus: "ready",
        },
        now,
        true,
      ),
    ).toBe("unavailable");
  });

  it("marks shares of failed albums unavailable even when authorized or expired", () => {
    expect(
      resolveShareAccess({ mode: "public", expiresAt: null, albumStatus: "failed" }, now),
    ).toBe("unavailable");
    expect(
      resolveShareAccess({ mode: "password", expiresAt: null, albumStatus: "failed" }, now, true),
    ).toBe("unavailable");
    expect(
      resolveShareAccess(
        {
          mode: "magic_link",
          expiresAt: new Date("2026-11-14T09:00:00Z"),
          albumStatus: "failed",
        },
        now,
        true,
      ),
    ).toBe("unavailable");
    expect(isShareUnavailable({ albumStatus: "failed" })).toBe(true);
    expect(isShareUnavailable({ albumStatus: "ready", revokedAt: null })).toBe(false);
  });
});

describe("statusForAccess", () => {
  it("maps access states to HTTP statuses", () => {
    expect(statusForAccess("expired")).toBe(410);
    expect(statusForAccess("password_required")).toBe(403);
    expect(statusForAccess("magic_link_required")).toBe(403);
    expect(statusForAccess("unavailable")).toBe(404);
  });
});
