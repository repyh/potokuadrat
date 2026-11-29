import "server-only";

import { getAppBaseUrl, getMailConfig, isSmtpConfigured, type SmtpConfig } from "./config";
import {
  buildInviteEmail,
  buildMagicLinkEmail,
  buildShareEmail,
  type InviteEmailInput,
  type MagicLinkEmailInput,
  type MailMessage,
  type ShareEmailInput,
} from "./templates";
import {
  createMailer,
  getMailer,
  redactMailError,
  sendMail,
  type CreateMailerDeps,
  type Mailer,
  type MailTransporter,
  type SendMailResult,
} from "./transport";

export {
  buildInviteEmail,
  buildMagicLinkEmail,
  buildShareEmail,
  createMailer,
  getAppBaseUrl,
  getMailConfig,
  getMailer,
  isSmtpConfigured,
  redactMailError,
  sendMail,
  type CreateMailerDeps,
  type InviteEmailInput,
  type MagicLinkEmailInput,
  type Mailer,
  type MailMessage,
  type MailTransporter,
  type SendMailResult,
  type ShareEmailInput,
  type SmtpConfig,
};

export async function sendMagicLinkEmail(
  input: MagicLinkEmailInput,
  mailer: Mailer = getMailer(),
): Promise<SendMailResult> {
  return mailer.sendMail(buildMagicLinkEmail(input));
}

export async function sendShareEmail(
  input: ShareEmailInput,
  mailer: Mailer = getMailer(),
): Promise<SendMailResult> {
  return mailer.sendMail(buildShareEmail(input));
}

export async function sendInviteEmail(
  input: InviteEmailInput,
  mailer: Mailer = getMailer(),
): Promise<SendMailResult> {
  return mailer.sendMail(buildInviteEmail(input));
}
