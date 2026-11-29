import "server-only";

import { getDb } from "@/server/db/client";

import type { AnalyticsCleanupRepository, AnalyticsEventRepository } from "./repository";
import {
  createDrizzleAnalyticsCleanupRepository,
  createDrizzleAnalyticsEventRepository,
} from "./repository";
import type { AnalyticsService } from "./service";
import { createAnalyticsService } from "./service";

let repository: AnalyticsEventRepository | null = null;
let cleanupRepository: AnalyticsCleanupRepository | null = null;
let service: AnalyticsService | null = null;

export function getAnalyticsService(): AnalyticsService {
  repository ??= createDrizzleAnalyticsEventRepository(getDb());
  service ??= createAnalyticsService({ repository });
  return service;
}

export function getAnalyticsCleanupRepository(): AnalyticsCleanupRepository {
  cleanupRepository ??= createDrizzleAnalyticsCleanupRepository(getDb());
  return cleanupRepository;
}
