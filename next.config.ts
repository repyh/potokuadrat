import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

import { buildSecurityHeaderRules } from "./src/server/security/headers";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "pg-boss", "better-auth"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      bodySizeLimit: "3mb",
    },
  },
  turbopack: {
    root: projectRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return buildSecurityHeaderRules();
  },
};

export default nextConfig;
