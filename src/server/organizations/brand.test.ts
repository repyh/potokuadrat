import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./runtime", () => ({
  getOrganizationRepository: () => ({ get: async () => null }),
}));

import { organizationBrandTitle } from "./brand";

describe("organizationBrandTitle", () => {
  it("prefers the organization title", () => {
    expect(
      organizationBrandTitle({ name: "Atelier", title: "Atelier Kusuma", logo: null, accent: null }),
    ).toBe("Atelier Kusuma");
  });

  it("falls back to the organization name when the title is blank", () => {
    expect(
      organizationBrandTitle({ name: "Atelier", title: "   ", logo: null, accent: null }),
    ).toBe("Atelier");
  });

  it("falls back to the shipped product name when no organization exists", () => {
    expect(organizationBrandTitle(null)).toBe("Potokuadrat");
    expect(organizationBrandTitle(undefined)).toBe("Potokuadrat");
  });
});
