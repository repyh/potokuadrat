import "server-only";

import { createDriveClient, type DriveClient } from "./client";
import {
  loadServiceAccount,
  readDriveConfig,
  readThumbCacheConfig,
  type DriveConfig,
} from "./config";
import {
  createThumbnailCache,
  enforceThumbnailCacheLimits,
  type ThumbnailCache,
} from "./thumb-cache";

interface DriveRuntime {
  config: DriveConfig;
  client: DriveClient;
  cache: ThumbnailCache;
}

let runtime: DriveRuntime | null = null;

/**
 * Lazily wires the Drive client and thumbnail cache from the environment. Keeping the
 * construction here means route handlers never read credentials or cache paths.
 */
export function getDriveRuntime(): DriveRuntime {
  if (!runtime) {
    const config = readDriveConfig();
    const client = createDriveClient({
      serviceAccount: () => loadServiceAccount(config.keyFile),
      maxDepth: config.indexMaxDepth,
      concurrency: config.concurrency,
    });
    const cache = createThumbnailCache({
      dir: config.cacheDir,
      drive: client,
      maxBytes: config.cacheMaxBytes,
      maxFiles: config.cacheMaxFiles,
    });

    runtime = { config, client, cache };
  }

  return runtime;
}

/**
 * Enforces thumbnail cache limits even when Drive credentials are not configured
 * (e.g. local dev with seed media).
 */
export function enforceThumbCacheLimits(): Promise<number> {
  if (runtime || process.env.GOOGLE_DRIVE_KEY_FILE?.trim()) {
    return getDriveRuntime().cache.enforceLimits();
  }
  return enforceThumbnailCacheLimits(readThumbCacheConfig());
}
