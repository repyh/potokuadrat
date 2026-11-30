import { connection } from "next/server";

import { ShareGateChrome, ShareUnavailablePanel } from "@/features/share/share-gate-chrome";
import {
  getOrganizationBrand,
  organizationBrandTitle,
} from "@/server/organizations/brand";

export default async function ShareNotFound() {
  await connection();
  const brand = await getOrganizationBrand();

  return (
    <ShareGateChrome
      brandTitle={organizationBrandTitle(brand)}
      brandLogo={brand?.logo ?? null}
      brandAccent={brand?.accent ?? null}
      footerEnabled={false}
    >
      <ShareUnavailablePanel />
    </ShareGateChrome>
  );
}
