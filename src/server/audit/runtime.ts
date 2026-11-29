import "server-only";

import { getDb } from "@/server/db/client";

import { createDrizzleAuditRepository, type AuditRepository } from "./repository";
import { createAuditService, type AuditService } from "./service";

let repository: AuditRepository | null = null;
let service: AuditService | null = null;

export function getAuditRepository(): AuditRepository {
  repository ??= createDrizzleAuditRepository(getDb());
  return repository;
}

export function getAuditService(): AuditService {
  service ??= createAuditService({ repository: getAuditRepository() });
  return service;
}
