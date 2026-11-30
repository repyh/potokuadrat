import type {
  MagicLinkDelivery,
  MagicLinkRequestInput,
  MagicLinkRequestResponse,
} from "@/contracts/share";
import { MAGIC_LINK_DELIVERIES } from "@/contracts/share";

export type MagicLinkGateStep = "email" | "sent" | "token";

export interface MagicLinkSentState {
  email: string;
  delivery: MagicLinkDelivery;
  message: string;
  resendCount: number;
}

export type MagicLinkRequestOutcome =
  | {
      ok: true;
      data: MagicLinkRequestResponse;
    }
  | {
      ok: false;
      error: string;
      rateLimited: boolean;
      retryAfterSeconds: number | null;
    };

export interface MagicSentCopy {
  eyebrow: string;
  title: string;
  emailLabel: string;
  description: string;
  secondaryNote: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RETRY_AFTER_SECONDS = 3600;

export function validateMagicRequestEmail(
  raw: string,
): { ok: true; email: string } | { ok: false; error: string } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: "Enter your invited email address." };
  }
  if (!EMAIL_PATTERN.test(trimmed)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  return { ok: true, email: trimmed };
}

/**
 * Extracts a raw magic token whether the client pasted the token directly or
 * pasted the full invitation link containing `?token=...`.
 */
export function extractMagicToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }

  if (trimmed.includes("://")) {
    try {
      const parsed = new URL(trimmed);
      const fromQuery = parsed.searchParams.get("token")?.trim();
      if (fromQuery) {
        return fromQuery;
      }
    } catch {
      // Fall through to raw token handling.
    }
  }

  if (trimmed.startsWith("?") || trimmed.includes("token=")) {
    const queryPart = trimmed.includes("?") ? trimmed.slice(trimmed.indexOf("?") + 1) : trimmed;
    const params = new URLSearchParams(queryPart);
    const fromQuery = params.get("token")?.trim();
    if (fromQuery) {
      return fromQuery;
    }
  }

  return trimmed;
}

export function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Math.min(parsed, MAX_RETRY_AFTER_SECONDS);
}

export function formatRateLimitError(
  serverError: string | undefined,
  retryAfterSeconds: number | null,
): string {
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    const unit = retryAfterSeconds === 1 ? "second" : "seconds";
    return `Too many requests. Try again in ${retryAfterSeconds} ${unit}.`;
  }
  return serverError?.trim() || "Too many requests. Try again shortly.";
}

export function parseMagicLinkRequestResponse(body: unknown): MagicLinkRequestResponse | null {
  if (!body || typeof body !== "object") {
    return null;
  }
  const candidate = body as Partial<MagicLinkRequestResponse>;
  if (
    candidate.accepted !== true ||
    typeof candidate.message !== "string" ||
    !candidate.message.trim()
  ) {
    return null;
  }
  if (
    typeof candidate.delivery !== "string" ||
    !(MAGIC_LINK_DELIVERIES as readonly string[]).includes(candidate.delivery)
  ) {
    return null;
  }
  return {
    accepted: true,
    delivery: candidate.delivery as MagicLinkDelivery,
    message: candidate.message,
  };
}

export async function requestMagicLink(
  slug: string,
  email: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MagicLinkRequestOutcome> {
  const payload: MagicLinkRequestInput = { email };

  try {
    const response = await fetchImpl(`/api/share/${encodeURIComponent(slug)}/magic/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => null)) as
      | (Partial<MagicLinkRequestResponse> & { error?: string })
      | null;

    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("retry-after"));
      return {
        ok: false,
        error: formatRateLimitError(body?.error, retryAfterSeconds),
        rateLimited: true,
        retryAfterSeconds,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        error: body?.error?.trim() || "Unable to send a sign-in link right now. Please try again.",
        rateLimited: false,
        retryAfterSeconds: null,
      };
    }

    const parsed = parseMagicLinkRequestResponse(body);
    if (!parsed) {
      return {
        ok: false,
        error: "Received an unexpected response. Please try again.",
        rateLimited: false,
        retryAfterSeconds: null,
      };
    }

    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      error: "Unable to reach the server right now. Please try again.",
      rateLimited: false,
      retryAfterSeconds: null,
    };
  }
}

export function buildMagicSentCopy(sent: MagicLinkSentState): MagicSentCopy {
  if (sent.delivery === "manual") {
    return {
      eyebrow: "Manual link delivery",
      title: "Ask for your personal link",
      emailLabel: "Requested for",
      description: sent.message,
      secondaryNote:
        "The photographer will share your personal link directly. Once you have it, open the link or paste your access token below.",
    };
  }

  return {
    eyebrow: "Magic link sent",
    title: "Magic link sent",
    emailLabel: "Requested for",
    description: sent.message,
    secondaryNote:
      "Check your inbox and spam folder for a one-time link to open this folio.",
  };
}
