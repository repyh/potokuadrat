export interface SecurityHeader {
  key: string;
  value: string;
}

export interface SecurityHeaderRule {
  source: string;
  headers: SecurityHeader[];
}

export interface SecurityHeadersOptions {
  /** Defaults to `process.env.NODE_ENV === "production"`. */
  isProduction?: boolean;
}

/**
 * Matches every route served by Next.js, including `/`, `/s/:slug`, `/admin`,
 * and `/api/health`.
 */
export const SECURITY_HEADERS_SOURCE = "/:path*";

/**
 * Two-year HSTS policy applied only in production (`NODE_ENV === "production"`).
 * Omitted in development/test so plain HTTP local servers never pin HTTPS.
 */
export const STRICT_TRANSPORT_SECURITY = "max-age=63072000; includeSubDomains";

/**
 * Deny browser capabilities the gallery never uses while avoiding experimental
 * tokens that trigger console warnings.
 */
export const PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), browsing-topics=()";

function resolveIsProduction(options?: SecurityHeadersOptions): boolean {
  return options?.isProduction ?? process.env.NODE_ENV === "production";
}

/**
 * Builds the enforced Content-Security-Policy header value.
 *
 * - `img-src 'self' data: blob:` matches upload-only local branding logos
 *   (`/api/branding/logo/...`), same-origin thumbnails (`/s/:slug/thumb/...`),
 *   and the client-side blob preview used before an upload is saved, with zero
 *   external `https:` image origins.
 * - `font-src 'self'` serves self-hosted fonts (`/fonts/young-serif.ttf`) with
 *   no third-party CDN.
 * - `script-src` and `style-src` allow `'unsafe-inline'` so Next.js 16 App
 *   Router hydration payloads (compatible with `cacheComponents: true`) and
 *   React inline style attributes work without a per-request nonce. Development
 *   adds `'unsafe-eval'` for Next.js HMR / source-mapped dev error stacks;
 *   production never allows `'unsafe-eval'`.
 */
export function buildContentSecurityPolicy(options?: SecurityHeadersOptions): string {
  const isProduction = resolveIsProduction(options);
  const scriptSrc = isProduction
    ? "'self' 'unsafe-inline'"
    : "'self' 'unsafe-inline' 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  return directives.join("; ");
}

/**
 * Returns the standard HTTP security headers applied to every response.
 */
export function buildSecurityHeaders(options?: SecurityHeadersOptions): SecurityHeader[] {
  const isProduction = resolveIsProduction(options);

  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy({ isProduction }) },
  ];

  if (isProduction) {
    headers.push({
      key: "Strict-Transport-Security",
      value: STRICT_TRANSPORT_SECURITY,
    });
  }

  return headers;
}

/**
 * Returns the `next.config.ts` `headers()` ruleset applying security headers
 * across all routes (`/:path*`).
 */
export function buildSecurityHeaderRules(
  options?: SecurityHeadersOptions,
): SecurityHeaderRule[] {
  return [
    {
      source: SECURITY_HEADERS_SOURCE,
      headers: buildSecurityHeaders(options),
    },
  ];
}
