"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { GalleryAccess, GalleryPreview } from "@/contracts/share";
import { Button, Field, Input } from "@/components/ui";

import {
  buildMagicSentCopy,
  extractMagicToken,
  requestMagicLink,
  validateMagicRequestEmail,
  type MagicLinkGateStep,
  type MagicLinkSentState,
} from "./magic-link-gate";
import { SHARE_GATE_HELPER_NOTE, ShareUnavailablePanel } from "./share-gate-chrome";
import "./client-gate-dialog.css";
import "./magic-sent-gate.css";

export interface ShareAccessGateProps {
  slug: string;
  access: Exclude<GalleryAccess, "ok">;
  initialToken?: string | null;
  preview?: GalleryPreview | null;
}

interface GatePanelProps {
  eyebrow: string;
  title: string;
  description: string;
  icon?: ReactNode;
  children?: ReactNode;
}

export interface MagicLinkSentPanelProps {
  sent: MagicLinkSentState;
  resending: boolean;
  cooldownSeconds: number;
  resendError: string | null;
  onResend: () => void;
  onTryDifferentEmail: () => void;
  onPasteToken: () => void;
}

function ArrowRightIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.25 8h9.25M8.75 4.25 12.5 8l-3.75 3.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      className="share-gate-state-icon"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 6v4.25l2.75 1.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg
      className="share-gate-state-icon"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2.5" y="4" width="15" height="12" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="m3.25 5 6.75 5.25L16.75 5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GatePanel({ eyebrow, title, description, icon, children }: GatePanelProps) {
  return (
    <section className="share-gate-card" aria-labelledby="share-gate-heading">
      {icon ? (
        <div className="share-gate-state-head">
          {icon}
          <p className="share-gate-eyebrow">{eyebrow}</p>
        </div>
      ) : (
        <p className="share-gate-eyebrow">{eyebrow}</p>
      )}
      <h1 id="share-gate-heading" className="share-gate-title">
        {title}
      </h1>
      <p className="share-gate-lede">{description}</p>
      {children}
      <p className="share-gate-helper">{SHARE_GATE_HELPER_NOTE}</p>
    </section>
  );
}

export function MagicLinkSentPanel({
  sent,
  resending,
  cooldownSeconds,
  resendError,
  onResend,
  onTryDifferentEmail,
  onPasteToken,
}: MagicLinkSentPanelProps) {
  const copy = buildMagicSentCopy(sent);
  const resendLabel =
    cooldownSeconds > 0 ? `Resend link (${cooldownSeconds}s)` : "Resend link";

  return (
    <GatePanel
      eyebrow={copy.eyebrow}
      icon={<MailIcon />}
      title={copy.title}
      description={copy.description}
    >
      <div className="share-gate-sent-panel">
        <div className="share-gate-sent-box">
          <p className="share-gate-sent-kicker">{copy.emailLabel}</p>
          <p className="share-gate-sent-email">{sent.email}</p>
        </div>

        <p className="share-gate-sent-note">{copy.secondaryNote}</p>

        {sent.resendCount > 0 && !resendError && (
          <p className="share-gate-sent-feedback" role="status">
            {sent.delivery === "email"
              ? "Another sign-in link request has been submitted."
              : "Delivery status checked again. Ask the photographer for your personal link."}
          </p>
        )}

        {resendError && (
          <p className="share-gate-sent-error" role="alert">
            {resendError}
          </p>
        )}

        <div className="share-gate-sent-actions">
          <Button
            type="button"
            variant="secondary"
            loading={resending}
            disabled={resending || cooldownSeconds > 0}
            className="share-gate-resend-btn"
            onClick={onResend}
          >
            {resendLabel}
          </Button>

          <div className="share-gate-switch-row">
            <button
              type="button"
              className="share-gate-text-action"
              onClick={onTryDifferentEmail}
              disabled={resending}
            >
              Try a different email
            </button>
            <button
              type="button"
              className="share-gate-text-action"
              onClick={onPasteToken}
              disabled={resending}
            >
              Paste token instead
            </button>
          </div>
        </div>
      </div>
    </GatePanel>
  );
}

export function ShareAccessGate({
  slug,
  access,
  initialToken = null,
  preview = null,
}: ShareAccessGateProps) {
  const router = useRouter();
  const hasInitialToken = Boolean(initialToken && initialToken.trim().length > 0);

  const [password, setPassword] = useState("");
  const [token, setToken] = useState(initialToken ?? "");
  const [email, setEmail] = useState("");
  const [magicStep, setMagicStep] = useState<MagicLinkGateStep>(
    hasInitialToken ? "token" : "email",
  );
  const [magicSent, setMagicSent] = useState<MagicLinkSentState | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRedeemedRef = useRef(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [cooldownSeconds]);

  const postUnlock = useCallback(
    async (
      endpoint: "access" | "magic",
      payload: Record<string, string>,
      fallbackError: string,
      replaceToCleanUrl: boolean,
    ) => {
      setSubmitting(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/share/${encodeURIComponent(slug)}/${endpoint}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          },
        );

        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          setError(body?.error ?? fallbackError);
          return;
        }

        if (replaceToCleanUrl) {
          router.replace(`/s/${encodeURIComponent(slug)}`);
        }
        router.refresh();
      } catch {
        setError("Unable to verify access right now. Please try again.");
      } finally {
        setSubmitting(false);
      }
    },
    [router, slug],
  );

  const redeemMagicToken = useCallback(
    async (rawToken: string) => {
      const extracted = extractMagicToken(rawToken);
      if (!extracted) {
        setError("Enter the link token.");
        return;
      }

      await postUnlock(
        "magic",
        { token: extracted },
        "This link is invalid or already used.",
        true,
      );
    },
    [postUnlock],
  );

  useEffect(() => {
    if (
      access === "magic_link_required" &&
      !autoRedeemedRef.current &&
      initialToken &&
      initialToken.trim().length >= 10
    ) {
      autoRedeemedRef.current = true;
      void redeemMagicToken(initialToken);
    }
  }, [access, initialToken, redeemMagicToken]);

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    await postUnlock("access", { password }, "Incorrect password.", false);
  };

  const handleMagicTokenSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    await redeemMagicToken(token);
  };

  const submitMagicEmailRequest = async (rawEmail: string, isResend: boolean) => {
    const validated = validateMagicRequestEmail(rawEmail);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    setSubmitting(true);
    setError(null);

    const outcome = await requestMagicLink(slug, validated.email);
    setSubmitting(false);

    if (!outcome.ok) {
      setError(outcome.error);
      if (outcome.rateLimited && outcome.retryAfterSeconds) {
        setCooldownSeconds(outcome.retryAfterSeconds);
      }
      return;
    }

    setCooldownSeconds(0);
    setMagicSent((prev) => ({
      email: validated.email,
      delivery: outcome.data.delivery,
      message: outcome.data.message,
      resendCount: isResend && prev ? prev.resendCount + 1 : 0,
    }));
    setMagicStep("sent");
  };

  const handleMagicEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    await submitMagicEmailRequest(email, false);
  };

  const handleMagicResend = async () => {
    if (submitting || cooldownSeconds > 0 || !magicSent) {
      return;
    }

    await submitMagicEmailRequest(magicSent.email, true);
  };

  const albumLabel = preview?.title
    ? preview.photographerName
      ? `${preview.title} by ${preview.photographerName}`
      : preview.title
    : "this private gallery";

  if (access === "password_required") {
    return (
      <GatePanel
        eyebrow="PRIVATE GALLERY"
        title={preview?.title ?? "Enter share password"}
        description={`Enter the password you were given to open ${albumLabel}.`}
      >
        <form onSubmit={handlePasswordSubmit} className="share-gate-form" noValidate>
          <Field label="Password" htmlFor="share-password" error={error ?? undefined}>
            <Input
              id="share-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoFocus
              required
              disabled={submitting}
              invalid={Boolean(error)}
              placeholder="Enter password"
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            className="share-gate-submit"
            iconRight={<ArrowRightIcon />}
          >
            Unlock album
          </Button>
        </form>
      </GatePanel>
    );
  }

  if (access === "magic_link_required") {
    if (magicStep === "sent" && magicSent) {
      return (
        <MagicLinkSentPanel
          sent={magicSent}
          resending={submitting}
          cooldownSeconds={cooldownSeconds}
          resendError={error}
          onResend={() => void handleMagicResend()}
          onTryDifferentEmail={() => {
            setError(null);
            setCooldownSeconds(0);
            setMagicStep("email");
          }}
          onPasteToken={() => {
            setError(null);
            setMagicStep("token");
          }}
        />
      );
    }

    if (magicStep === "token") {
      return (
        <GatePanel
          eyebrow="PRIVATE GALLERY"
          title={preview?.title ?? "Unlock with your invitation"}
          description="This private gallery requires a personal one-time invitation token. Open the link from your invitation or paste your token below."
        >
          <form onSubmit={handleMagicTokenSubmit} className="share-gate-form" noValidate>
            <Field
              label="Invitation token"
              htmlFor="share-magic-token"
              error={error ?? undefined}
            >
              <Input
                id="share-magic-token"
                type="text"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
                required
                disabled={submitting}
                invalid={Boolean(error)}
                placeholder="Paste invitation token"
              />
            </Field>

            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              className="share-gate-submit"
              iconRight={<ArrowRightIcon />}
            >
              Open folio
            </Button>
          </form>

          <div className="share-gate-disclosure">
            <button
              type="button"
              className="share-gate-text-action"
              onClick={() => {
                setError(null);
                setMagicStep("email");
              }}
              disabled={submitting}
            >
              Need a new link? Request one by email
            </button>
          </div>
        </GatePanel>
      );
    }

    return (
      <GatePanel
        eyebrow="PRIVATE GALLERY"
        title={preview?.title ?? "Unlock with your invitation"}
        description={`Enter your invited email address to receive a one-time sign-in link for ${albumLabel}.`}
      >
        <form onSubmit={handleMagicEmailSubmit} className="share-gate-form" noValidate>
          <Field
            label="Email address"
            htmlFor="share-magic-email"
            error={error ?? undefined}
          >
            <Input
              id="share-magic-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) {
                  setError(null);
                }
              }}
              autoFocus
              required
              disabled={submitting}
              invalid={Boolean(error)}
              placeholder="Enter your invited email address"
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            className="share-gate-submit"
            iconRight={<ArrowRightIcon />}
          >
            Send sign-in link
          </Button>
        </form>

        <div className="share-gate-disclosure">
          <button
            type="button"
            className="share-gate-text-action"
            onClick={() => {
              setError(null);
              setMagicStep("token");
            }}
            disabled={submitting}
          >
            Have a token or link already? Paste access token
          </button>
        </div>
      </GatePanel>
    );
  }

  if (access === "expired") {
    return (
      <GatePanel
        eyebrow="Link expired"
        icon={<ClockIcon />}
        title={preview?.title ? `${preview.title} has expired` : "This share link has expired"}
        description="The viewing window for this folio has closed. Ask the photographer for a new link if you still need access."
      />
    );
  }

  return <ShareUnavailablePanel />;
}
