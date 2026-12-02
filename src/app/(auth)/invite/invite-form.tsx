"use client";

import { useActionState } from "react";

import { Alert, Button, Field, Input } from "@/components/ui";

import { acceptInviteAction, type AcceptInviteState } from "./actions";

const initialState: AcceptInviteState = {};

export interface InviteFormProps {
  token: string;
  email: string;
}

export function InviteForm({ token, email }: InviteFormProps) {
  const [state, formAction, pending] = useActionState(acceptInviteAction, initialState);

  return (
    <form action={formAction} className="auth-form" noValidate>
      <input type="hidden" name="token" value={token} />

      <Field htmlFor="invite-email" label="Email">
        <Input id="invite-email" type="email" value={email} readOnly disabled />
      </Field>

      <Field htmlFor="invite-name" label="Your name">
        <Input
          id="invite-name"
          name="name"
          type="text"
          autoComplete="name"
          defaultValue={state.fields?.name}
          required
          disabled={pending}
        />
      </Field>

      <Field
        htmlFor="invite-password"
        label="Password"
        hint="At least 12 characters."
      >
        <Input
          id="invite-password"
          name="password"
          type="password"
          revealPassword
          autoComplete="new-password"
          minLength={12}
          required
          disabled={pending}
        />
      </Field>

      {state.error && (
        <Alert tone="danger" title="Could not activate account">
          {state.error}
        </Alert>
      )}

      <Button type="submit" loading={pending} disabled={pending}>
        Create account
      </Button>
    </form>
  );
}
