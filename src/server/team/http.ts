import "server-only";

import { jsonError } from "@/server/auth/api";

import {
  TeamConflictError,
  TeamInvitationError,
  TeamNotFoundError,
  TeamRateLimitError,
  TeamValidationError,
} from "./service";

export function teamErrorResponse(error: unknown, fallbackMessage: string): Response {
  if (error instanceof TeamValidationError) {
    return jsonError(400, error.message);
  }
  if (error instanceof TeamNotFoundError) {
    return jsonError(404, error.message);
  }
  if (error instanceof TeamConflictError) {
    return jsonError(409, error.message);
  }
  if (error instanceof TeamRateLimitError) {
    return Response.json(
      { error: error.message },
      {
        status: 429,
        headers: { "retry-after": String(error.retryAfterSeconds) },
      },
    );
  }
  if (error instanceof TeamInvitationError) {
    const status = error.reason === "invalid" ? 404 : 410;
    return Response.json({ error: error.message, code: error.reason }, { status });
  }

  console.error(`[team] ${fallbackMessage}:`, error);
  return jsonError(500, fallbackMessage);
}
