"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { GalleryAccess, GalleryPreview } from "@/contracts/share";
import { Button, Field, Input } from "@/components/ui";

import { SHARE_GATE_HELPER_NOTE, ShareUnavailablePanel } from "./share-gate-chrome";
import "./client-gate-dialog.css";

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

export function ShareAccessGate({
  slug,
  access,
  initialToken = null,
  preview = null,
}: ShareAccessGateProps) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [token, setToken] = useState(initialToken ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRedeemedRef = useRef(false);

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
      const trimmed = rawToken.trim();
      if (!trimmed) {
        setError("Enter the link token.");
        return;
      }

      await postUnlock(
        "magic",
        { token: trimmed },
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

  const handleMagicSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    await redeemMagicToken(token);
  };

  if (access === "password_required") {
    const albumLabel = preview?.title
      ? preview.photographerName
        ? `${preview.title} by ${preview.photographerName}`
        : preview.title
      : "this private gallery";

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
    return (
      <GatePanel
        eyebrow="PRIVATE GALLERY"
        title={preview?.title ?? "Unlock with your invitation"}
        description="This private gallery requires a personal one-time invitation token. Open the link from your invitation or paste your token below."
      >
        <form onSubmit={handleMagicSubmit} className="share-gate-form" noValidate>
          <Field
            label="Invitation token"
            htmlFor="share-magic-token"
            error={error ?? undefined}
          >
            <Input
              id="share-magic-token"
              type="text"
              value={token}
              onChange={(event) => setToken(event.target.value)}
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
