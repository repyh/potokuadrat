import { describe, expect, it } from "vitest";

import type { AuditEventSummary } from "@/contracts/audit";

import {
  AUDIT_CSV_HEADERS,
  escapeCsvCell,
  neutralizeFormulaCell,
  serializeAuditEventsCsv,
} from "./csv";

describe("neutralizeFormulaCell", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-2+3", "'-2+3"],
    ["@SUM(1,2)", "'@SUM(1,2)"],
    ["\t123", "'\t123"],
    ["\r=1+1", "'\r=1+1"],
    ["  =SUM(A1:A2)", "'  =SUM(A1:A2)"],
    ["\n+1+1", "'\n+1+1"],
    ["   -10", "'   -10"],
    ["  @evil", "'  @evil"],
  ])("prefixes dangerous formula cell %j", (input, expected) => {
    expect(neutralizeFormulaCell(input)).toBe(expected);
  });

  it.each([
    ["", ""],
    ["hello", "hello"],
    ["  hello", "  hello"],
    ["2026-11-30T00:00:00.000Z", "2026-11-30T00:00:00.000Z"],
    ["share-slug-123", "share-slug-123"],
    ["user@example.com", "user@example.com"],
    ["mode=public", "mode=public"],
  ])("leaves safe value %j unchanged", (input, expected) => {
    expect(neutralizeFormulaCell(input)).toBe(expected);
  });
});

describe("escapeCsvCell", () => {
  it("quotes cells containing commas, quotes, CR, or LF per RFC 4180", () => {
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
  });

  it("neutralizes formulas before RFC 4180 quoting", () => {
    expect(escapeCsvCell('=HYPERLINK("http://evil.test","click")')).toBe(
      `"'=HYPERLINK(""http://evil.test"",""click"")"`,
    );
    expect(escapeCsvCell("\rhello")).toBe(`"'\rhello"`);
  });

  it("renders null and undefined as empty string", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell(0)).toBe("0");
  });
});

describe("serializeAuditEventsCsv", () => {
  it("serializes header and rows with CRLF endings and formula neutralization", () => {
    const events: AuditEventSummary[] = [
      {
        id: "evt-1",
        createdAt: "2026-11-29T10:00:00.000Z",
        actorUserId: "user-1",
        actorEmail: "admin@example.com",
        category: "privacy",
        action: "organization.strip_metadata.updated",
        targetType: "organization",
        targetId: "org-1",
        targetLabel: '=SUM(A1:A2), "Atelier"',
        scope: "organization",
        beforeValue: "enabled",
        afterValue: "disabled",
        affectedCount: 3,
      },
      {
        id: "evt-2",
        createdAt: "2026-11-28T10:00:00.000Z",
        actorUserId: null,
        actorEmail: "system",
        category: "users",
        action: "user.disabled",
        targetType: "user",
        targetId: "user-2",
        targetLabel: "+evil@example.com",
        scope: "user",
        beforeValue: "active",
        afterValue: "disabled",
        affectedCount: null,
      },
    ];

    const csv = serializeAuditEventsCsv(events);
    expect(csv).toBe(
      [
        AUDIT_CSV_HEADERS.join(","),
        'evt-1,2026-11-29T10:00:00.000Z,privacy,organization.strip_metadata.updated,admin@example.com,user-1,organization,org-1,"\'=SUM(A1:A2), ""Atelier""",organization,enabled,disabled,3',
        "evt-2,2026-11-28T10:00:00.000Z,users,user.disabled,system,,user,user-2,'+evil@example.com,user,active,disabled,",
        "",
      ].join("\r\n"),
    );
  });
});
