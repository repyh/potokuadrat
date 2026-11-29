import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { pingDatabase } = vi.hoisted(() => ({
  pingDatabase: vi.fn<() => Promise<void>>(),
}));

vi.mock("@/server/db/client", () => ({ pingDatabase }));
// `connection()` needs a request scope that a unit test does not have.
vi.mock("next/server", () => ({ connection: async () => {} }));

async function getHealth(): Promise<Response> {
  const { GET } = await import("@/app/api/health/route");
  return GET();
}

describe("GET /api/health", () => {
  const originalSmtpEnv = {
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,
    SMTP_FROM: process.env.SMTP_FROM,
  };

  beforeEach(() => {
    pingDatabase.mockReset();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    delete process.env.SMTP_FROM;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalSmtpEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("reports ok and smtpConfigured=false when the database answers without SMTP", async () => {
    pingDatabase.mockResolvedValueOnce();

    const response = await getHealth();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      database: "up",
      smtpConfigured: false,
    });
  });

  it("reports smtpConfigured=true when SMTP_HOST is set without leaking credentials or hostnames", async () => {
    pingDatabase.mockResolvedValueOnce();
    process.env.SMTP_HOST = "smtp.secret-relay.internal";
    process.env.SMTP_USER = "secret-smtp-user";
    process.env.SMTP_PASSWORD = "secret-smtp-password";

    const response = await getHealth();
    const json = await response.json();
    const raw = JSON.stringify(json);

    expect(response.status).toBe(200);
    expect(json).toEqual({ status: "ok", database: "up", smtpConfigured: true });
    expect(raw).not.toMatch(/secret-relay|secret-smtp-user|secret-smtp-password/);
  });

  it("returns 503 when the database is unreachable", async () => {
    pingDatabase.mockRejectedValueOnce(new Error("connect ECONNREFUSED 10.0.0.5:5432"));

    const response = await getHealth();

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      status: "unavailable",
      database: "down",
      smtpConfigured: false,
    });
  });

  it("never echoes the driver error in the body", async () => {
    // The endpoint is reachable without authentication, so the message must not
    // carry hostnames, ports or connection strings.
    pingDatabase.mockRejectedValueOnce(
      new Error("password authentication failed for user potokuadrat at 10.0.0.5:5432"),
    );

    const response = await getHealth();
    const body = JSON.stringify(await response.json());

    expect(body).not.toMatch(/potokuadrat|10\.0\.0\.5|5432|authentication/);
  });
});
