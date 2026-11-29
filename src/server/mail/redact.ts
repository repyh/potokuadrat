/**
 * Produces a safe error summary for logs without leaking SMTP credentials,
 * auth headers, or magic/invite tokens embedded in URLs.
 */
export function redactMailError(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Unknown mail delivery error";
  }

  const extra = error as Error & { code?: unknown; responseCode?: unknown; command?: unknown };
  const parts: string[] = [];

  if (typeof extra.code === "string" && extra.code) {
    parts.push(`code=${extra.code}`);
  }
  if (typeof extra.responseCode === "number") {
    parts.push(`responseCode=${extra.responseCode}`);
  }
  if (typeof extra.command === "string" && extra.command) {
    parts.push(`command=${extra.command}`);
  }

  const sanitizedMessage = error.message
    .replace(/([?&](?:token|invite|password|pass|secret)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/(auth(?:orization)?\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/(pass(?:word)?\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/([a-z]+:\/\/[^:\s/]+:)[^@\s/]+(@)/gi, "$1[redacted]$2");

  if (parts.length > 0) {
    return `${parts.join(" ")}: ${sanitizedMessage}`;
  }
  return sanitizedMessage || "Mail delivery failed";
}
