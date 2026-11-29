import {
  AUDIT_CATEGORIES,
  AUDIT_RANGES,
  type AuditCategory,
  type AuditLogQuery,
  type AuditRange,
} from "@/contracts/audit";

export type ParsedAuditQueryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const CATEGORY_SET: ReadonlySet<string> = new Set(AUDIT_CATEGORIES);
const RANGE_SET: ReadonlySet<string> = new Set(AUDIT_RANGES);

function parseOptionalCategory(
  raw: string | null,
): ParsedAuditQueryResult<AuditCategory | undefined> {
  if (raw === null || raw.trim() === "") {
    return { ok: true, data: undefined };
  }
  const value = raw.trim();
  if (!CATEGORY_SET.has(value)) {
    return {
      ok: false,
      error: `Invalid category. Expected one of: ${AUDIT_CATEGORIES.join(", ")}.`,
    };
  }
  return { ok: true, data: value as AuditCategory };
}

function parseOptionalRange(raw: string | null): ParsedAuditQueryResult<AuditRange | undefined> {
  if (raw === null || raw.trim() === "") {
    return { ok: true, data: undefined };
  }
  const value = raw.trim();
  if (!RANGE_SET.has(value)) {
    return {
      ok: false,
      error: `Invalid range. Expected one of: ${AUDIT_RANGES.join(", ")}.`,
    };
  }
  return { ok: true, data: value as AuditRange };
}

function parseOptionalPositiveInt(
  raw: string | null,
  field: string,
): ParsedAuditQueryResult<number | undefined> {
  if (raw === null || raw.trim() === "") {
    return { ok: true, data: undefined };
  }
  const value = raw.trim();
  if (!/^\d+$/.test(value)) {
    return { ok: false, error: `Invalid ${field}. Expected a positive integer.` };
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { ok: false, error: `Invalid ${field}. Expected a positive integer.` };
  }
  return { ok: true, data: parsed };
}

export function parseAuditQueryParams(
  searchParams: URLSearchParams,
): ParsedAuditQueryResult<AuditLogQuery> {
  const category = parseOptionalCategory(searchParams.get("category"));
  if (!category.ok) {
    return category;
  }

  const range = parseOptionalRange(searchParams.get("range"));
  if (!range.ok) {
    return range;
  }

  const page = parseOptionalPositiveInt(searchParams.get("page"), "page");
  if (!page.ok) {
    return page;
  }

  const limit = parseOptionalPositiveInt(searchParams.get("limit"), "limit");
  if (!limit.ok) {
    return limit;
  }

  return {
    ok: true,
    data: {
      category: category.data,
      range: range.data,
      page: page.data,
      limit: limit.data,
    },
  };
}

export function parseAuditExportParams(
  searchParams: URLSearchParams,
): ParsedAuditQueryResult<Pick<AuditLogQuery, "category" | "range">> {
  const category = parseOptionalCategory(searchParams.get("category"));
  if (!category.ok) {
    return category;
  }

  const range = parseOptionalRange(searchParams.get("range"));
  if (!range.ok) {
    return range;
  }

  return {
    ok: true,
    data: {
      category: category.data,
      range: range.data,
    },
  };
}
