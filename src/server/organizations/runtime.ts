import "server-only";

import { getAuditRepository } from "@/server/audit/runtime";
import { getDb } from "@/server/db/client";

import type { OrganizationRepository } from "./repository";
import { createDrizzleOrganizationRepository } from "./repository";
import type { OrganizationService } from "./service";
import { createOrganizationService } from "./service";

let repository: OrganizationRepository | null = null;
let service: OrganizationService | null = null;

export function getOrganizationRepository(): OrganizationRepository {
  repository ??= createDrizzleOrganizationRepository(getDb());
  return repository;
}

export function getOrganizationService(): OrganizationService {
  service ??= createOrganizationService({
    repository: getOrganizationRepository(),
    audit: getAuditRepository(),
  });
  return service;
}
