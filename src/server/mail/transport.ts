import "server-only";

import { createHash } from "node:crypto";

import nodemailer from "nodemailer";

import { getMailConfig, type SmtpConfig } from "./config";
import { redactMailError } from "./redact";
import type { MailMessage } from "./templates";

export { redactMailError };

export interface MailTransporter {
  sendMail(options: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{ messageId?: string }>;
}

export type SendMailResult =
  | { sent: true; messageId: string }
  | { sent: false; reason: "not_configured" };

export interface Mailer {
  isConfigured(): boolean;
  sendMail(message: MailMessage): Promise<SendMailResult>;
}

export interface CreateMailerDeps {
  getConfig?: () => SmtpConfig | null;
  createTransport?: (config: SmtpConfig) => MailTransporter;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 15_000;

function createNodemailerTransport(config: SmtpConfig): MailTransporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    connectionTimeout: DEFAULT_TIMEOUT_MS,
    greetingTimeout: DEFAULT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
}

function configFingerprint(config: SmtpConfig): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        config.host,
        config.port,
        config.secure,
        config.auth?.user ?? null,
        config.auth?.pass ?? null,
        config.from,
      ]),
    )
    .digest("hex");
}

export function createMailer(deps: CreateMailerDeps = {}): Mailer {
  const resolveConfig = deps.getConfig ?? (() => getMailConfig());
  const transportFactory = deps.createTransport ?? createNodemailerTransport;

  let cachedKey: string | null = null;
  let cachedTransport: MailTransporter | null = null;

  function getTransport(config: SmtpConfig): MailTransporter {
    const key = configFingerprint(config);
    if (!cachedTransport || cachedKey !== key) {
      cachedTransport = transportFactory(config);
      cachedKey = key;
    }
    return cachedTransport;
  }

  return {
    isConfigured() {
      return resolveConfig() !== null;
    },

    async sendMail(message) {
      const config = resolveConfig();
      if (!config) {
        return { sent: false, reason: "not_configured" };
      }

      const transport = getTransport(config);
      const info = await transport.sendMail({
        from: config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });

      return { sent: true, messageId: info.messageId ?? "" };
    },
  };
}

let defaultMailer: Mailer | null = null;

export function getMailer(): Mailer {
  defaultMailer ??= createMailer();
  return defaultMailer;
}

export async function sendMail(message: MailMessage): Promise<SendMailResult> {
  return getMailer().sendMail(message);
}
