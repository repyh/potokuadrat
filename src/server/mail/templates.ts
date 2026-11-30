export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MagicLinkEmailInput {
  to: string;
  url: string;
  albumTitle?: string | null;
  photographerName?: string | null;
  expiresAt?: string | null;
}

export interface ShareEmailInput {
  to: string;
  url: string;
  albumTitle: string;
  photographerName?: string | null;
  message?: string | null;
  expiresAt?: string | null;
}

export interface InviteEmailInput {
  to: string;
  inviteUrl: string;
  role: string;
  invitedByName?: string | null;
  invitedByEmail?: string | null;
  organizationName?: string | null;
  expiresAt?: string | null;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Prevents SMTP header injection via CRLF in dynamic subjects. */
function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function formatExpiry(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) {
    return null;
  }
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toUTCString();
}

function renderHtmlLayout(params: {
  eyebrow: string;
  heading: string;
  intro: string;
  note?: string | null;
  ctaLabel: string;
  ctaUrl: string;
  footerLines: string[];
}): string {
  const escapedUrl = escapeHtml(params.ctaUrl);
  const noteBlock = params.note
    ? `<p style="margin:0 0 20px;padding-left:12px;border-left:2px solid #c6d0c3;color:#50675d;font-size:15px;line-height:1.6;">${escapeHtml(params.note)}</p>`
    : "";
  const footerHtml = params.footerLines
    .map(
      (line) =>
        `<p style="margin:0 0 8px;color:#50675d;font-size:13px;line-height:1.5;">${escapeHtml(line)}</p>`,
    )
    .join("");

  return [
    "<!doctype html>",
    '<html lang="en">',
    '<body style="margin:0;padding:24px;background-color:#e9eee2;font-family:Arial,Helvetica,sans-serif;color:#183c34;">',
    '<div style="max-width:560px;margin:0 auto;background-color:#f8f8f0;border:1px solid #c6d0c3;padding:32px;">',
    `<p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#50675d;">${escapeHtml(params.eyebrow)}</p>`,
    `<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-weight:400;font-size:26px;line-height:1.15;color:#183c34;">${escapeHtml(params.heading)}</h1>`,
    `<p style="margin:0 0 20px;color:#183c34;font-size:15px;line-height:1.6;">${escapeHtml(params.intro)}</p>`,
    noteBlock,
    `<p style="margin:0 0 24px;"><a href="${escapedUrl}" style="display:inline-block;padding:12px 20px;background-color:#183c34;color:#f8f8f0;border:1px solid #183c34;text-decoration:none;font-size:14px;font-weight:700;">${escapeHtml(params.ctaLabel)}</a></p>`,
    `<p style="margin:0 0 20px;padding-top:16px;border-top:1px solid #c6d0c3;color:#50675d;font-size:12px;line-height:1.5;word-break:break-all;">Or open this link directly:<br/><a href="${escapedUrl}" style="color:#183c34;">${escapedUrl}</a></p>`,
    footerHtml,
    "</div>",
    "</body>",
    "</html>",
  ]
    .filter(Boolean)
    .join("");
}

export function buildMagicLinkEmail(input: MagicLinkEmailInput): MailMessage {
  const albumLabel = input.albumTitle?.trim() || "your private gallery";
  const photographer = input.photographerName?.trim() || null;
  const expiry = formatExpiry(input.expiresAt);

  const subject = sanitizeHeader(
    input.albumTitle?.trim()
      ? `Your private link to ${input.albumTitle.trim()}`
      : "Your private gallery sign-in link",
  );

  const intro = photographer
    ? `${photographer} sent you a personal one-time sign-in link for ${albumLabel}.`
    : `Use your personal one-time sign-in link below to open ${albumLabel}.`;

  const footerLines = [
    "This link can only be used once and is intended solely for you.",
    ...(expiry ? [`Link expires: ${expiry}`] : []),
  ];

  const textLines = [
    intro,
    "",
    input.url,
    "",
    ...footerLines,
  ];

  return {
    to: input.to,
    subject,
    text: textLines.join("\n"),
    html: renderHtmlLayout({
      eyebrow: photographer ? `Personal invitation · ${photographer}` : "Personal invitation",
      heading: input.albumTitle?.trim() ? `Open ${input.albumTitle.trim()}` : "Open your gallery",
      intro,
      ctaLabel: "Open gallery",
      ctaUrl: input.url,
      footerLines,
    }),
  };
}

export function buildShareEmail(input: ShareEmailInput): MailMessage {
  const albumTitle = input.albumTitle.trim() || "Photo gallery";
  const photographer = input.photographerName?.trim() || null;
  const expiry = formatExpiry(input.expiresAt);
  const personalMessage = input.message?.trim() || null;

  const subject = sanitizeHeader(
    photographer ? `${photographer} shared ${albumTitle} with you` : `${albumTitle} is ready to view`,
  );

  const intro = photographer
    ? `${photographer} shared the photo gallery "${albumTitle}" with you.`
    : `The photo gallery "${albumTitle}" is ready for you to view.`;

  const footerLines = expiry ? [`Available until: ${expiry}`] : [];

  const textLines = [
    intro,
    ...(personalMessage ? ["", personalMessage] : []),
    "",
    input.url,
    ...(footerLines.length > 0 ? ["", ...footerLines] : []),
  ];

  return {
    to: input.to,
    subject,
    text: textLines.join("\n"),
    html: renderHtmlLayout({
      eyebrow: photographer ? `Shared gallery · ${photographer}` : "Shared gallery",
      heading: albumTitle,
      intro,
      note: personalMessage,
      ctaLabel: "View gallery",
      ctaUrl: input.url,
      footerLines,
    }),
  };
}

export function buildInviteEmail(input: InviteEmailInput): MailMessage {
  const orgName = input.organizationName?.trim() || "Potokuadrat";
  const roleLabel = input.role.trim() || "member";
  const inviter = input.invitedByName?.trim() || input.invitedByEmail?.trim() || null;
  const expiry = formatExpiry(input.expiresAt);

  const subject = sanitizeHeader(`You're invited to join ${orgName}`);

  const intro = inviter
    ? `${inviter} invited you to join ${orgName} as a ${roleLabel}.`
    : `You have been invited to join ${orgName} as a ${roleLabel}.`;

  const footerLines = [
    "If you were not expecting this invitation, you can safely ignore this email.",
    ...(expiry ? [`Invitation expires: ${expiry}`] : []),
  ];

  const textLines = [
    intro,
    "",
    input.inviteUrl,
    "",
    ...footerLines,
  ];

  return {
    to: input.to,
    subject,
    text: textLines.join("\n"),
    html: renderHtmlLayout({
      eyebrow: `${orgName} team invitation`,
      heading: `Join ${orgName}`,
      intro,
      ctaLabel: "Accept invitation",
      ctaUrl: input.inviteUrl,
      footerLines,
    }),
  };
}
