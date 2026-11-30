"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";

import type { AuditEventSummary, AuditLogPage, AuditRange } from "@/contracts/audit";
import { Alert, Button, EmptyState, Select } from "@/components/ui";

import {
  AUDIT_CATEGORY_FILTERS,
  AUDIT_PAGE_SIZE,
  AUDIT_RANGE_OPTIONS,
  AUDIT_SETTINGS_SUBNAV_ITEMS,
  buildAuditApiUrl,
  buildAuditExportUrl,
  formatAuditAction,
  formatAuditActor,
  formatAuditAffectedCount,
  formatAuditCategory,
  formatAuditCountLabel,
  formatAuditRetentionCopy,
  formatAuditScope,
  formatAuditTarget,
  formatAuditTimeFull,
  formatAuditTimeTable,
  formatAuditValue,
  getAuditPagination,
  isPrivacyExposureChange,
  serializeAuditEntryForCopy,
  type AuditCategoryFilter,
} from "./audit-log";

import "./audit-log.css";

export interface AuditLogViewProps {
  initialPage: AuditLogPage;
  initialRetentionMonths: number;
  initialCategory?: AuditCategoryFilter;
  initialRange?: AuditRange;
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.5v8M4.75 7.5L8 10.75L11.25 7.5M2.75 13h10.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="5.25"
        y="5.25"
        width="8"
        height="8.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M10.75 5.25V2.75h-8v8.5h2.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function AuditLogView({
  initialPage,
  initialRetentionMonths,
  initialCategory = "all",
  initialRange = "30d",
}: AuditLogViewProps) {
  const [category, setCategory] = useState<AuditCategoryFilter>(initialCategory);
  const [range, setRange] = useState<AuditRange>(initialRange);
  const [pageData, setPageData] = useState<AuditLogPage>(initialPage);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPage.events[0]?.id ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const selectedEvent: AuditEventSummary | null =
    pageData.events.find((event) => event.id === selectedId) ??
    pageData.events[0] ??
    null;

  const pagination = getAuditPagination(
    pageData.page,
    pageData.limit || AUDIT_PAGE_SIZE,
    pageData.total,
  );
  const exportUrl = buildAuditExportUrl({ category, range });
  const retentionCopy = formatAuditRetentionCopy(initialRetentionMonths);
  const hasActiveFilters = category !== "all" || range !== "30d";

  const fetchAuditPage = async (
    nextCategory: AuditCategoryFilter,
    nextRange: AuditRange,
    nextPage: number,
  ) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const url = buildAuditApiUrl({
        category: nextCategory,
        range: nextRange,
        page: nextPage,
        limit: pageData.limit || AUDIT_PAGE_SIZE,
      });

      const response = await fetch(url, {
        method: "GET",
        signal: controller.signal,
        headers: { accept: "application/json" },
      });

      const body = (await response.json().catch(() => null)) as
        | AuditLogPage
        | { error?: string }
        | null;

      if (!response.ok || !body || !("events" in body)) {
        const message =
          body && "error" in body && typeof body.error === "string"
            ? body.error
            : "Could not load audit log entries.";
        setError(message);
        return;
      }

      setPageData(body);
      setSelectedId((prev) =>
        prev && body.events.some((event) => event.id === prev)
          ? prev
          : (body.events[0]?.id ?? null),
      );
      setCopyError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError("Network error while loading audit log entries.");
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const handleCategoryChange = (nextCategory: AuditCategoryFilter) => {
    if (nextCategory === category && !error) {
      return;
    }
    setCategory(nextCategory);
    void fetchAuditPage(nextCategory, range, 1);
  };

  const handleRangeChange = (nextRange: AuditRange) => {
    if (nextRange === range && !error) {
      return;
    }
    setRange(nextRange);
    void fetchAuditPage(category, nextRange, 1);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage === pageData.page || loading) {
      return;
    }
    void fetchAuditPage(category, range, nextPage);
  };

  const handleResetFilters = () => {
    setCategory("all");
    setRange("30d");
    void fetchAuditPage("all", "30d", 1);
  };

  const handleSelectRow = (eventId: string) => {
    setSelectedId(eventId);
    setCopyError(null);
  };

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLTableRowElement>,
    eventId: string,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleSelectRow(eventId);
    }
  };

  const handleCopyEntry = async () => {
    if (!selectedEvent) {
      return;
    }
    setCopyError(null);
    const payload = serializeAuditEntryForCopy(selectedEvent);

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(payload);
      setCopiedId(selectedEvent.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 2000);
    } catch {
      setCopiedId(null);
      setCopyError(
        "Clipboard access was blocked by this browser. Select the details above to copy manually.",
      );
    }
  };

  const beforeLabel = selectedEvent
    ? formatAuditValue(selectedEvent.beforeValue, selectedEvent.action)
    : null;
  const afterLabel = selectedEvent
    ? formatAuditValue(selectedEvent.afterValue, selectedEvent.action)
    : null;
  const affectedLabel = selectedEvent ? formatAuditAffectedCount(selectedEvent) : null;
  const hasDiffPills = beforeLabel !== null || afterLabel !== null;
  const afterIsWarning = selectedEvent ? isPrivacyExposureChange(selectedEvent) : false;
  const isCopied = Boolean(selectedEvent && copiedId === selectedEvent.id);

  return (
    <section className="admin-page" aria-labelledby="audit-log-heading">
      <header className="admin-page-header">
        <div>
          <h1 id="audit-log-heading">Audit log</h1>
          <p className="auth-lede">{retentionCopy}</p>
        </div>

        <a
          href={exportUrl}
          download
          className="ui-btn ui-btn-secondary ui-btn-md audit-export-link"
        >
          <span className="ui-btn-icon" aria-hidden="true">
            <DownloadIcon />
          </span>
          <span className="ui-btn-label">Export CSV</span>
        </a>
      </header>

      <nav className="audit-settings-subnav" aria-label="Settings pages">
        {AUDIT_SETTINGS_SUBNAV_ITEMS.map((item) => {
          const isActive = item.id === "audit";
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`audit-settings-subnav-link ${isActive ? "is-active" : ""}`.trim()}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {error && (
        <Alert
          tone="danger"
          title="Could not refresh audit log"
          onDismiss={() => setError(null)}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchAuditPage(category, range, pageData.page)}
            >
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      <div className="audit-toolbar">
        <div
          className="audit-toolbar-chips"
          role="group"
          aria-label="Filter audit events by category"
        >
          {AUDIT_CATEGORY_FILTERS.map((filter) => {
            const active = category === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={active}
                className={`audit-chip ${active ? "is-active" : ""}`.trim()}
                onClick={() => handleCategoryChange(filter.value)}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <div className="audit-toolbar-controls">
          <Select
            aria-label="Date range"
            className="audit-range-select"
            value={range}
            options={AUDIT_RANGE_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
            }))}
            onChange={(e) => handleRangeChange(e.target.value as AuditRange)}
          />
          <span className="audit-count-readout" aria-live="polite">
            {loading ? "Updating…" : formatAuditCountLabel(pageData.total)}
          </span>
        </div>
      </div>

      <div className="audit-split">
        <div className="audit-table-column">
          {pageData.events.length === 0 ? (
            <div className="audit-empty-frame">
              <EmptyState
                title="No audit events match this view"
                description={
                  hasActiveFilters
                    ? "Try a wider date range or switch back to all categories to review earlier activity."
                    : "Privacy policy updates, share access changes, and team role events will appear here automatically."
                }
                action={
                  hasActiveFilters ? (
                    <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                      Reset filters
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div
              className={`audit-table-frame ${loading ? "is-loading" : ""}`.trim()}
              aria-busy={loading || undefined}
            >
              <table className="audit-table" aria-label="Audit log entries">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Target</th>
                  </tr>
                </thead>
                <tbody>
                  {pageData.events.map((event) => {
                    const isSelected = selectedEvent?.id === event.id;
                    const actorLabel = formatAuditActor(event.actorEmail);
                    const targetLabel = formatAuditTarget(event);
                    return (
                      <tr
                        key={event.id}
                        tabIndex={0}
                        aria-selected={isSelected}
                        className={isSelected ? "is-selected" : undefined}
                        onClick={() => handleSelectRow(event.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, event.id)}
                      >
                        <td className="audit-cell-time">
                          {formatAuditTimeTable(event.createdAt)}
                        </td>
                        <td className="audit-cell-actor" title={actorLabel}>
                          {actorLabel}
                        </td>
                        <td>
                          <div className="audit-cell-action">
                            <span className="audit-action-primary">
                              {formatAuditAction(event)}
                            </span>
                            <span className="audit-action-category">
                              {formatAuditCategory(event.category)}
                            </span>
                          </div>
                        </td>
                        <td className="audit-cell-target" title={targetLabel}>
                          {targetLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pageData.total > pageData.events.length && (
            <div className="audit-pager" aria-label="Audit log pagination">
              <span className="audit-pager-count">
                Showing {pagination.start}–{pagination.end} of {pageData.total.toLocaleString("en-US")}
              </span>
              <div className="audit-pager-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasPrev || loading}
                  onClick={() => handlePageChange(pagination.clampedPage - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasNext || loading}
                  onClick={() => handlePageChange(pagination.clampedPage + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>

        <aside className="audit-inspector" aria-labelledby="audit-inspector-heading">
          <div className="audit-inspector-head">
            <h2 id="audit-inspector-heading" className="audit-inspector-eyebrow">
              Change detail
            </h2>
            {selectedEvent && (
              <span
                className={`audit-category-badge ${
                  selectedEvent.category === "privacy" ? "is-privacy" : ""
                }`.trim()}
              >
                {formatAuditCategory(selectedEvent.category)}
              </span>
            )}
          </div>

          {selectedEvent ? (
            <>
              <h3 className="audit-inspector-title">
                {formatAuditAction(selectedEvent)}
              </h3>

              {(hasDiffPills || affectedLabel) && (
                <div className="audit-diff-block">
                  {hasDiffPills && (
                    <div className="audit-diff-pills">
                      {beforeLabel !== null && (
                        <span className="audit-diff-pill">
                          <span className="audit-diff-pill-label">Before ·</span>
                          <span>{beforeLabel}</span>
                        </span>
                      )}
                      {beforeLabel !== null && afterLabel !== null && (
                        <span className="audit-diff-arrow" aria-hidden="true">
                          →
                        </span>
                      )}
                      {afterLabel !== null && (
                        <span
                          className={`audit-diff-pill ${
                            afterIsWarning ? "is-warning" : "is-after"
                          }`.trim()}
                        >
                          <span className="audit-diff-pill-label">After ·</span>
                          <span>{afterLabel}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {affectedLabel && (
                    <p className="audit-affected-line">{affectedLabel}</p>
                  )}
                </div>
              )}

              <dl className="audit-detail-list">
                <div className="audit-detail-row">
                  <dt>Actor</dt>
                  <dd>{formatAuditActor(selectedEvent.actorEmail)}</dd>
                </div>
                <div className="audit-detail-row">
                  <dt>Time</dt>
                  <dd>{formatAuditTimeFull(selectedEvent.createdAt)}</dd>
                </div>
                <div className="audit-detail-row">
                  <dt>Target</dt>
                  <dd>{formatAuditTarget(selectedEvent)}</dd>
                </div>
                <div className="audit-detail-row">
                  <dt>Scope</dt>
                  <dd>{formatAuditScope(selectedEvent)}</dd>
                </div>
                <div className="audit-detail-row">
                  <dt>Action</dt>
                  <dd className="audit-detail-code">{selectedEvent.action}</dd>
                </div>
              </dl>

              <div className="audit-inspector-foot">
                <div className="audit-inspector-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    iconLeft={<CopyIcon />}
                    onClick={() => void handleCopyEntry()}
                  >
                    {isCopied ? "Copied" : "Copy entry"}
                  </Button>
                  <span className="audit-detail-code" title={selectedEvent.id}>
                    #{selectedEvent.id.slice(0, 8)}
                  </span>
                </div>
                {copyError && (
                  <p className="audit-copy-error" role="alert">
                    {copyError}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="audit-inspector-empty">
              Select an audit entry from the table to inspect its actor, scope, and
              before/after change details.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
