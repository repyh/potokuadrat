import "server-only";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  auth?: {
    user: string;
    pass: string;
  };
  from: string;
}

const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTP_FROM = "Potokuadrat <no-reply@localhost>";

function parsePort(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return DEFAULT_SMTP_PORT;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return DEFAULT_SMTP_PORT;
  }
  return parsed;
}

export type MailEnv = Record<string, string | undefined>;

/**
 * Reads SMTP transport configuration from environment variables.
 * Returns `null` when `SMTP_HOST` is blank or unset so callers fall back
 * cleanly to manual copyable links without throwing at startup.
 */
export function getMailConfig(env: MailEnv = process.env): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim() ?? "";
  if (!host) {
    return null;
  }

  const port = parsePort(env.SMTP_PORT);
  const user = env.SMTP_USER?.trim() ?? "";
  const pass = env.SMTP_PASSWORD ?? "";
  const from = env.SMTP_FROM?.trim() || DEFAULT_SMTP_FROM;

  return {
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass } : undefined,
    from,
  };
}

/** True when `SMTP_HOST` is configured for outbound email delivery. */
export function isSmtpConfigured(env: MailEnv = process.env): boolean {
  return getMailConfig(env) !== null;
}

/** Resolves the public application base URL used in outbound links. */
export function getAppBaseUrl(env: MailEnv = process.env): string {
  return (
    env.APP_URL?.trim() ||
    env.BETTER_AUTH_URL?.trim() ||
    "http://localhost:3000"
  );
}
