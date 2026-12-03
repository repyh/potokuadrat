import { afterEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../../../next.config";
import {
  PERMISSIONS_POLICY,
  SECURITY_HEADERS_SOURCE,
  STRICT_TRANSPORT_SECURITY,
  buildContentSecurityPolicy,
  buildSecurityHeaderRules,
  buildSecurityHeaders,
  type SecurityHeader,
} from "./headers";

function toHeaderMap(headers: SecurityHeader[]): Map<string, string> {
  return new Map(headers.map((header) => [header.key.toLowerCase(), header.value]));
}

function parseCsp(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();

  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (!name) continue;
    directives.set(name.toLowerCase(), values);
  }

  return directives;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildContentSecurityPolicy", () => {
  it("enforces strict production directives with same-origin assets and no external image origins", () => {
    const csp = buildContentSecurityPolicy({ isProduction: true });
    const directives = parseCsp(csp);

    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(directives.get("font-src")).toEqual(["'self'"]);
    expect(directives.get("connect-src")).toEqual(["'self'"]);
    expect(directives.get("frame-src")).toEqual(["'none'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);

    // Never allow external image origins, wildcards, third-party CDNs, or eval in production.
    expect(directives.get("img-src")).not.toContain("https:");
    expect(directives.get("img-src")).not.toContain("http:");
    expect(directives.get("img-src")).not.toContain("*");
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/https?:|[*]/i);
    expect(directives.has("upgrade-insecure-requests")).toBe(false);
  });

  it("allows unsafe-eval only outside production for Next.js dev tooling", () => {
    const devCsp = buildContentSecurityPolicy({ isProduction: false });
    const directives = parseCsp(devCsp);

    expect(directives.get("script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]);
    expect(directives.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(directives.get("font-src")).toEqual(["'self'"]);
  });
});

describe("buildSecurityHeaders", () => {
  it("includes all baseline headers and omits HSTS outside production", () => {
    const headers = toHeaderMap(buildSecurityHeaders({ isProduction: false }));

    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("permissions-policy")).toBe(PERMISSIONS_POLICY);
    expect(headers.get("content-security-policy")).toBe(
      buildContentSecurityPolicy({ isProduction: false }),
    );
    expect(headers.has("strict-transport-security")).toBe(false);
  });

  it("adds HSTS only when isProduction is true", () => {
    const headers = toHeaderMap(buildSecurityHeaders({ isProduction: true }));

    expect(headers.get("strict-transport-security")).toBe(STRICT_TRANSPORT_SECURITY);
    expect(headers.get("content-security-policy")).toBe(
      buildContentSecurityPolicy({ isProduction: true }),
    );
  });

  it("derives production mode from NODE_ENV when options are omitted", () => {
    vi.stubEnv("NODE_ENV", "production");
    const prodHeaders = toHeaderMap(buildSecurityHeaders());
    expect(prodHeaders.get("strict-transport-security")).toBe(STRICT_TRANSPORT_SECURITY);
    expect(prodHeaders.get("content-security-policy")).not.toContain("'unsafe-eval'");

    vi.stubEnv("NODE_ENV", "development");
    const devHeaders = toHeaderMap(buildSecurityHeaders());
    expect(devHeaders.has("strict-transport-security")).toBe(false);

    vi.stubEnv("NODE_ENV", "test");
    const testHeaders = toHeaderMap(buildSecurityHeaders());
    expect(testHeaders.has("strict-transport-security")).toBe(false);
  });
});

describe("next.config.ts security headers wiring", () => {
  it("applies the catch-all /:path* rule and preserves existing NextConfig fields", async () => {
    expect(nextConfig.output).toBe("standalone");
    expect(nextConfig.serverExternalPackages).toEqual(["pg", "pg-boss", "better-auth"]);
    expect(nextConfig.cacheComponents).toBe(true);
    expect(nextConfig.partialPrefetching).toBe(true);
    expect(nextConfig.turbopack).toBeDefined();
    expect(nextConfig.headers).toBeTypeOf("function");

    vi.stubEnv("NODE_ENV", "production");
    const prodRules = await nextConfig.headers!();
    expect(prodRules).toEqual(buildSecurityHeaderRules({ isProduction: true }));
    expect(prodRules).toHaveLength(1);
    expect(prodRules[0]?.source).toBe(SECURITY_HEADERS_SOURCE);

    const prodMap = toHeaderMap(prodRules[0]!.headers);
    expect(prodMap.get("strict-transport-security")).toBe(STRICT_TRANSPORT_SECURITY);
    expect(parseCsp(prodMap.get("content-security-policy")!).get("img-src")).toEqual([
      "'self'",
      "data:",
      "blob:",
    ]);

    vi.stubEnv("NODE_ENV", "development");
    const devRules = await nextConfig.headers!();
    const devMap = toHeaderMap(devRules[0]!.headers);
    expect(devMap.has("strict-transport-security")).toBe(false);
  });
});
