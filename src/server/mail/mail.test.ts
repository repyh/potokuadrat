import { describe, expect, it, vi } from "vitest";

import {
  buildInviteEmail,
  buildMagicLinkEmail,
  buildShareEmail,
  createMailer,
  getMailConfig,
  isSmtpConfigured,
  redactMailError,
  sendInviteEmail,
  sendMagicLinkEmail,
  sendShareEmail,
  type MailTransporter,
  type SmtpConfig,
} from "./index";

describe("mail config", () => {
  it("returns null and false when SMTP_HOST is unset or blank", () => {
    expect(getMailConfig({})).toBeNull();
    expect(getMailConfig({ SMTP_HOST: "   " })).toBeNull();
    expect(isSmtpConfigured({})).toBe(false);
    expect(isSmtpConfigured({ SMTP_HOST: "" })).toBe(false);
  });

  it("parses host, port, TLS mode, auth, and sender", () => {
    expect(
      getMailConfig({
        SMTP_HOST: "smtp.example.com",
        SMTP_PORT: "465",
        SMTP_USER: "mailer@example.com",
        SMTP_PASSWORD: "super-secret-password",
        SMTP_FROM: "Studio <studio@example.com>",
      }),
    ).toEqual({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      auth: {
        user: "mailer@example.com",
        pass: "super-secret-password",
      },
      from: "Studio <studio@example.com>",
    });
    expect(isSmtpConfigured({ SMTP_HOST: "smtp.example.com" })).toBe(true);
  });

  it("supports unauthenticated relays and falls back to port 587 on invalid ports", () => {
    expect(
      getMailConfig({
        SMTP_HOST: "mailpit",
        SMTP_PORT: "not-a-port",
      }),
    ).toEqual({
      host: "mailpit",
      port: 587,
      secure: false,
      auth: undefined,
      from: "Potokuadrat <no-reply@localhost>",
    });
  });
});

describe("mail templates", () => {
  it("builds HTML-escaped magic-link email with sanitized subject", () => {
    const mail = buildMagicLinkEmail({
      to: "guest@example.com",
      url: "https://gallery.test/s/harbour?token=secret-tok",
      albumTitle: 'Harbour <Light>\r\nBcc: evil@example.com',
      photographerName: 'A & B "Studio"',
      expiresAt: "2026-12-01T12:00:00.000Z",
    });

    expect(mail.to).toBe("guest@example.com");
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).toContain("https://gallery.test/s/harbour?token=secret-tok");
    expect(mail.html).toContain("&lt;Light&gt;");
    expect(mail.html).toContain("A &amp; B &quot;Studio&quot;");
    expect(mail.html).toContain("https://gallery.test/s/harbour?token=secret-tok");
  });

  it("builds share notification email with optional note", () => {
    const mail = buildShareEmail({
      to: "client@example.com",
      url: "https://gallery.test/s/wedding",
      albumTitle: "Autumn Wedding",
      photographerName: "Nadia",
      message: "Hope you love these!",
      expiresAt: "2026-12-15T00:00:00.000Z",
    });

    expect(mail.subject).toBe("Nadia shared Autumn Wedding with you");
    expect(mail.text).toContain("Hope you love these!");
    expect(mail.text).toContain("https://gallery.test/s/wedding");
    expect(mail.html).toContain("Autumn Wedding");
  });

  it("builds team invitation email", () => {
    const mail = buildInviteEmail({
      to: "new-member@example.com",
      inviteUrl: "https://gallery.test/invite?token=inv-123",
      role: "member",
      invitedByName: "Chris",
      organizationName: "Potokuadrat Studio",
      expiresAt: "2026-12-10T00:00:00.000Z",
    });

    expect(mail.subject).toBe("You're invited to join Potokuadrat Studio");
    expect(mail.text).toContain("Chris invited you to join Potokuadrat Studio as a member.");
    expect(mail.text).toContain("https://gallery.test/invite?token=inv-123");
    expect(mail.html).toContain("Accept invitation");
  });

  it("uses the resolved accent palette for the CTA and card rule", () => {
    const mail = buildShareEmail({
      to: "client@example.com",
      url: "https://gallery.test/s/wedding",
      albumTitle: "Autumn Wedding",
      accent: "#2e6bc4",
    });

    expect(mail.html).toContain("background-color:#2e6bc4");
    expect(mail.html).toContain("border-top:4px solid #2e6bc4");
  });

  it("falls back to the shipped palette for a missing or invalid accent", () => {
    const mail = buildInviteEmail({
      to: "member@example.com",
      inviteUrl: "https://gallery.test/invite?token=inv",
      role: "member",
      accent: '"><script>alert(1)</script>',
    });

    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("background-color:#183c34");
    expect(mail.html).toContain("background-color:#f8f8f0");
  });

  it("renders square-cornered Potokuadrat token styling without border-radius", () => {
    const messages = [
      buildMagicLinkEmail({
        to: "guest@example.com",
        url: "https://gallery.test/s/harbour?token=tok",
      }),
      buildShareEmail({
        to: "client@example.com",
        url: "https://gallery.test/s/wedding",
        albumTitle: "Autumn Wedding",
      }),
      buildInviteEmail({
        to: "member@example.com",
        inviteUrl: "https://gallery.test/invite?token=inv",
        role: "member",
      }),
    ];

    for (const mail of messages) {
      expect(mail.html).not.toMatch(/border-radius/i);
      expect(mail.html).toContain("#183c34");
      expect(mail.html).toContain("#f8f8f0");
      expect(mail.html).toContain("#c6d0c3");
    }
  });
});

describe("createMailer", () => {
  it("returns not_configured and never creates a transport when SMTP is unset", async () => {
    const createTransport = vi.fn();
    const mailer = createMailer({
      getConfig: () => null,
      createTransport,
    });

    expect(mailer.isConfigured()).toBe(false);
    await expect(
      sendMagicLinkEmail(
        { to: "guest@example.com", url: "https://gallery.test/s/x?token=abc" },
        mailer,
      ),
    ).resolves.toEqual({ sent: false, reason: "not_configured" });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("reuses a cached transport for unchanged config and sends all template types", async () => {
    const sendMailSpy = vi.fn(async () => ({ messageId: "<msg-1@example.com>" }));
    const createTransport = vi.fn((): MailTransporter => ({ sendMail: sendMailSpy }));
    const config: SmtpConfig = {
      host: "smtp.example.com",
      port: 587,
      secure: false,
      auth: { user: "u", pass: "p" },
      from: "Potokuadrat <no-reply@example.com>",
    };

    const mailer = createMailer({
      getConfig: () => config,
      createTransport,
    });

    expect(mailer.isConfigured()).toBe(true);

    const r1 = await sendMagicLinkEmail(
      { to: "a@example.com", url: "https://gallery.test/s/a?token=tok1" },
      mailer,
    );
    const r2 = await sendShareEmail(
      { to: "b@example.com", url: "https://gallery.test/s/b", albumTitle: "B" },
      mailer,
    );
    const r3 = await sendInviteEmail(
      { to: "c@example.com", inviteUrl: "https://gallery.test/invite?token=tok2", role: "admin" },
      mailer,
    );

    expect(r1).toEqual({ sent: true, messageId: "<msg-1@example.com>" });
    expect(r2).toEqual({ sent: true, messageId: "<msg-1@example.com>" });
    expect(r3).toEqual({ sent: true, messageId: "<msg-1@example.com>" });
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMailSpy).toHaveBeenCalledTimes(3);
    expect(sendMailSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        from: "Potokuadrat <no-reply@example.com>",
        to: "a@example.com",
      }),
    );
  });

  it("propagates transport failures for retry handling", async () => {
    const sendMailSpy = vi.fn(async () => {
      throw new Error("550 Mailbox unavailable");
    });
    const mailer = createMailer({
      getConfig: () => ({
        host: "smtp.example.com",
        port: 587,
        secure: false,
        from: "Potokuadrat <no-reply@example.com>",
      }),
      createTransport: () => ({ sendMail: sendMailSpy }),
    });

    await expect(
      sendShareEmail(
        { to: "b@example.com", url: "https://gallery.test/s/b", albumTitle: "B" },
        mailer,
      ),
    ).rejects.toThrow("550 Mailbox unavailable");
  });
});

describe("redactMailError", () => {
  it("strips tokens, passwords, and credentials from error messages", () => {
    const err = Object.assign(
      new Error(
        "Failed for https://gallery.test/s/foo?token=secret-magic-tok&invite=inv-secret password=my-pass smtp://user:topsecret@smtp.example.com",
      ),
      { code: "EAUTH", responseCode: 535, command: "AUTH PLAIN" },
    );

    const redacted = redactMailError(err);

    expect(redacted).toContain("code=EAUTH");
    expect(redacted).toContain("responseCode=535");
    expect(redacted).not.toContain("secret-magic-tok");
    expect(redacted).not.toContain("inv-secret");
    expect(redacted).not.toContain("my-pass");
    expect(redacted).not.toContain("topsecret");
  });
});
