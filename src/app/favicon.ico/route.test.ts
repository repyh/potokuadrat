import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getOrganizationMock = vi.fn();

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/organizations/runtime", () => ({
  getOrganizationRepository: () => ({ get: getOrganizationMock }),
}));

import { GET } from "./route";

const LOGO_NAME = "550e8400-e29b-41d4-a716-446655440000.png";
const LOGO_PATH = `/api/branding/logo/${LOGO_NAME}`;

describe("GET /favicon.ico", () => {
  let tmpDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "pk-favicon-"));
    process.env.BRANDING_DIR = tmpDir;
  });

  afterEach(async () => {
    delete process.env.BRANDING_DIR;
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("serves the shipped default icon when no logo is configured", async () => {
    getOrganizationMock.mockResolvedValueOnce({ logo: null });

    const response = await GET(new Request("https://example.test/favicon.ico"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/x-icon");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it("serves the uploaded organization logo with its MIME type", async () => {
    await writeFile(path.join(tmpDir, LOGO_NAME), new Uint8Array([137, 80, 78, 71]));
    getOrganizationMock.mockResolvedValueOnce({ logo: LOGO_PATH });

    const response = await GET(new Request("https://example.test/favicon.ico"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([137, 80, 78, 71]),
    );
  });

  it("falls back to the default icon when the stored logo file is missing", async () => {
    getOrganizationMock.mockResolvedValueOnce({ logo: LOGO_PATH });

    const response = await GET(new Request("https://example.test/favicon.ico"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/x-icon");
  });

  it("revalidates with an ETag so logo changes show up without a rebuild", async () => {
    getOrganizationMock.mockResolvedValue({ logo: null });

    const first = await GET(new Request("https://example.test/favicon.ico"));
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();
    expect(first.headers.get("cache-control")).toBe("no-cache");

    const second = await GET(
      new Request("https://example.test/favicon.ico", {
        headers: { "if-none-match": etag ?? "" },
      }),
    );
    expect(second.status).toBe(304);
  });
});
