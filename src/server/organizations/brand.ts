import "server-only";

import { cache } from "react";

import { getOrganizationRepository } from "./runtime";

export interface OrganizationBrand {
  name: string;
  title: string | null;
  logo: string | null;
  accent: string | null;
}

export const FALLBACK_BRAND_TITLE = "Potokuadrat";

/**
 * Organization branding shared by document titles, brand marks, and theme
 * accents. React `cache` keeps a layout and its `generateMetadata` on one query
 * per request, and a failed lookup falls back instead of taking the shell down.
 */
export const getOrganizationBrand = cache(
  async (): Promise<OrganizationBrand | null> => {
    try {
      const row = await getOrganizationRepository().get();
      if (!row) {
        return null;
      }

      return {
        name: row.name,
        title: row.title,
        logo: row.logo,
        accent: row.accent,
      };
    } catch (error) {
      console.error("[organization] brand lookup failed:", error);
      return null;
    }
  },
);

/** `organizations.title` wins over `name`; the shipped product name is the last resort. */
export function organizationBrandTitle(
  brand: OrganizationBrand | null | undefined,
): string {
  return brand?.title?.trim() || brand?.name?.trim() || FALLBACK_BRAND_TITLE;
}
