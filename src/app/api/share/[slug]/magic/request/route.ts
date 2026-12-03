import { z } from "zod";

import type { MagicLinkRequestInput, MagicLinkRequestResponse } from "@/contracts/share";
import { enqueueSendMagicLink } from "@/server/jobs";
import { getAppBaseUrl, isSmtpConfigured } from "@/server/mail/config";
import { redactMailError } from "@/server/mail/redact";
import { accessErrorMessage, isShareUnavailable, statusForAccess } from "@/server/shares/access";
import { resolveEffectiveBranding } from "@/server/shares/branding";
import { isShareActive } from "@/server/shares/policy";
import {
  clientKey,
  magicRequestEmailLimiter,
  magicRequestIpLimiter,
  recipientKey,
} from "@/server/shares/rate-limit";
import { getShareRepository } from "@/server/shares/runtime";
import { createMagicToken, magicLinkUrl, magicTokenExpiry } from "@/server/shares/token";
import { emailSchema } from "@/server/shares/validation";

const bodySchema: z.ZodType<MagicLinkRequestInput> = z.object({
  email: emailSchema,
});

const EMAIL_RESPONSE: MagicLinkRequestResponse = {
  accepted: true,
  delivery: "email",
  message: "If that email is on the guest list, a fresh sign-in link is on its way.",
};

const MANUAL_RESPONSE: MagicLinkRequestResponse = {
  accepted: true,
  delivery: "manual",
  message:
    "Email delivery is not enabled on this server. Ask the photographer for your personal link.",
};

type Context = { params: Promise<{ slug: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { slug } = await params;
  const repository = getShareRepository();
  const share = await repository.findBySlug(slug);

  if (!share) {
    return Response.json({ error: "Share not found." }, { status: 404 });
  }
  if (isShareUnavailable(share)) {
    return Response.json(
      { error: accessErrorMessage("unavailable") },
      { status: statusForAccess("unavailable") },
    );
  }
  if (!isShareActive(share)) {
    return Response.json({ error: "Share expired." }, { status: 410 });
  }
  if (share.mode !== "magic_link") {
    return Response.json({ error: "This share does not use magic links." }, { status: 400 });
  }

  const ipLimit = magicRequestIpLimiter.consume(clientKey(request, share.id));
  if (!ipLimit.ok) {
    return Response.json(
      { error: "Too many requests. Try again shortly." },
      { status: 429, headers: { "retry-after": String(ipLimit.retryAfterSeconds) } },
    );
  }

  const payload = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Enter a valid email." },
      { status: 400 },
    );
  }

  // Rate limit per share + email before checking recipient membership so responses
  // stay identical whether or not the address is on the guest list.
  const emailLimit = magicRequestEmailLimiter.consume(recipientKey(share.id, parsed.data.email));
  if (!emailLimit.ok) {
    return Response.json(
      { error: "Too many requests. Try again shortly." },
      { status: 429, headers: { "retry-after": String(emailLimit.retryAfterSeconds) } },
    );
  }

  if (!isSmtpConfigured()) {
    return Response.json(MANUAL_RESPONSE, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  }

  const { token, tokenHash } = createMagicToken();
  const expiresAt = magicTokenExpiry();
  const recipient = await repository.rotateRecipientTokenByEmail(
    share.id,
    parsed.data.email,
    tokenHash,
    expiresAt,
  );

  if (recipient) {
    const branding = resolveEffectiveBranding({
      share: share.shareBranding,
      album: share.albumBranding,
      organization: { accent: share.organizationAccent ?? null },
    });
    try {
      await enqueueSendMagicLink({
        to: recipient.email,
        url: magicLinkUrl(getAppBaseUrl(), share.slug, token),
        albumTitle: share.albumTitle,
        photographerName: share.photographerName,
        expiresAt: expiresAt.toISOString(),
        accent: branding.accent,
        shareId: share.id,
        recipientId: recipient.id,
      });
    } catch (error) {
      console.error(
        `[shares] failed to enqueue magic-link email for share ${share.id}: ${redactMailError(error)}`,
      );
    }
  }

  return Response.json(EMAIL_RESPONSE, {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}
