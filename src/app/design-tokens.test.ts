import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve(process.cwd(), "src");

function collectCssFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectCssFiles(full));
    } else if (entry.endsWith(".css")) {
      results.push(full);
    }
  }
  return results.sort();
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * Only circular user avatars, circular favorite markers, and native circular radio
 * inputs may declare border-radius per DESIGN.md ("The Open Photographic Folio").
 */
const ALLOWED_CIRCULAR_SELECTORS = new Set([
  ".ui-radio-input",
  ".ui-radio-input:checked::after",
  ".share-fav-btn",
  ".admin-spine-avatar",
  ".team-avatar",
]);

describe("DESIGN.md visual token & anti-slop regression checks", () => {
  const cssFiles = collectCssFiles(SRC_ROOT);

  it("discovers all shipped CSS files under src/", () => {
    expect(cssFiles.length).toBeGreaterThanOrEqual(11);
  });

  it("forbids backdrop-filter, decorative gradients, and curved carousel rules in all CSS", () => {
    for (const file of cssFiles) {
      const rel = path.relative(SRC_ROOT, file);
      const css = stripComments(readFileSync(file, "utf8"));

      expect(css, `${rel} must not use backdrop-filter`).not.toMatch(/backdrop-filter\s*:/i);
      expect(css, `${rel} must not use CSS gradients`).not.toMatch(
        /(?:linear|radial|conic)-gradient\s*\(/i,
      );
      expect(css, `${rel} must not contain dead curved-card/carousel rules`).not.toMatch(
        /\.curved-(?:card|carousel)/,
      );
    }
  });

  it("forbids stacked or decorative box-shadow declarations in all CSS", () => {
    for (const file of cssFiles) {
      const rel = path.relative(SRC_ROOT, file);
      const css = stripComments(readFileSync(file, "utf8"));
      const matches = [...css.matchAll(/box-shadow\s*:\s*([^;]+);/gi)];

      for (const match of matches) {
        expect(
          match[1]?.trim().toLowerCase(),
          `${rel} contains disallowed box-shadow: ${match[1]}`,
        ).toBe("none");
      }
    }
  });

  it("restricts border-radius strictly to 50% on approved circular controls", () => {
    const rulePattern = /([^{}]+)\{([^{}]+)\}/g;

    for (const file of cssFiles) {
      const rel = path.relative(SRC_ROOT, file);
      const css = stripComments(readFileSync(file, "utf8"));

      for (const match of css.matchAll(rulePattern)) {
        const selectorBlock = match[1]?.trim() ?? "";
        const body = match[2] ?? "";
        const radiusMatches = [...body.matchAll(/border-radius\s*:\s*([^;]+);/gi)];
        if (radiusMatches.length === 0) {
          continue;
        }

        const selectors = selectorBlock
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

        for (const radiusMatch of radiusMatches) {
          const value = radiusMatch[1]?.trim();
          expect(value, `${rel} (${selectorBlock}) must use 50% for circular controls`).toBe("50%");
        }

        for (const selector of selectors) {
          expect(
            ALLOWED_CIRCULAR_SELECTORS.has(selector),
            `${rel} applies border-radius to non-exempt selector "${selector}"`,
          ).toBe(true);
        }
      }
    }
  });

  it("uses solid --paper background on .site-navbar", () => {
    const globals = stripComments(readFileSync(path.join(SRC_ROOT, "app/globals.css"), "utf8"));
    expect(globals).toMatch(/\.site-navbar\s*\{[^}]*background:\s*var\(--paper\);/);
  });

  it("keeps the ADR-0001 removals out of the tree", () => {
    const repoRoot = path.resolve(process.cwd());
    expect(existsSync(path.join(repoRoot, "config.json"))).toBe(false);
    expect(existsSync(path.join(SRC_ROOT, "app/showcase"))).toBe(false);
    expect(existsSync(path.join(SRC_ROOT, "components/showcase-carousel.tsx"))).toBe(false);
    expect(existsSync(path.join(SRC_ROOT, "components/ui/file-dropzone.tsx"))).toBe(false);
    expect(existsSync(path.join(SRC_ROOT, "components/ui/event-primitives.tsx"))).toBe(false);
  });

  it("wires --brand-* derived tokens across folio, admin, auth, and preview scopes", () => {
    const globals = stripComments(readFileSync(path.join(SRC_ROOT, "app/globals.css"), "utf8"));
    expect(globals).toContain(".folio-frame,");
    expect(globals).toContain(".admin-shell,");
    expect(globals).toContain(".auth-shell,");
    expect(globals).toContain(".brand-theme");
    expect(globals).toContain("--accent-ink: var(--brand-accent-ink, #183c34);");
    expect(globals).toContain("--ink: var(--brand-ink, #183c34);");
    expect(globals).toContain("--ground: var(--brand-ground, var(--brand-paper, #e9eee2));");
    expect(globals).toContain("--paper: var(--brand-surface, #f8f8f0);");
  });
});
