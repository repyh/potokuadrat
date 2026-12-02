"use client";

import {
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

import { useFieldContext } from "./field";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  invalid?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** Renders a Show/Hide toggle button inside the input shell when type="password". */
  revealPassword?: boolean;
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
  currentLength?: number;
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  placeholder?: string;
  invalid?: boolean;
}

function mergeDescribedBy(explicit?: string, fromField?: string): string | undefined {
  const parts = [explicit, fromField].filter(Boolean);
  if (parts.length === 0) {
    return undefined;
  }
  return Array.from(new Set(parts.join(" ").split(/\s+/))).join(" ");
}

export function Input({
  invalid,
  prefix,
  suffix,
  revealPassword = false,
  disabled = false,
  type = "text",
  className = "",
  "aria-describedby": ariaDescribedBy,
  ...rest
}: InputProps) {
  const fieldCtx = useFieldContext();
  const [revealed, setRevealed] = useState(false);

  const isInvalid = invalid ?? fieldCtx.invalid ?? false;
  const describedBy = mergeDescribedBy(ariaDescribedBy, fieldCtx.describedBy);
  const canReveal = revealPassword && type === "password";
  const resolvedType = canReveal && revealed ? "text" : type;

  return (
    <div
      className={`ui-input-shell ${isInvalid ? "ui-input-invalid" : ""} ${
        disabled ? "ui-input-disabled" : ""
      } ${className}`.trim()}
    >
      {prefix && <span className="ui-input-affix ui-input-prefix">{prefix}</span>}
      <input
        type={resolvedType}
        disabled={disabled}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        className="ui-input-control"
        {...rest}
      />
      {canReveal && (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={revealed}
          aria-label={revealed ? "Hide password" : "Show password"}
          onClick={() => setRevealed((prev) => !prev)}
          className="ui-input-reveal-btn"
        >
          {revealed ? "Hide" : "Show"}
        </button>
      )}
      {suffix && <span className="ui-input-affix ui-input-suffix">{suffix}</span>}
    </div>
  );
}

export function Textarea({
  invalid,
  disabled = false,
  maxLength,
  currentLength,
  className = "",
  "aria-describedby": ariaDescribedBy,
  ...rest
}: TextareaProps) {
  const fieldCtx = useFieldContext();
  const isInvalid = invalid ?? fieldCtx.invalid ?? false;
  const describedBy = mergeDescribedBy(ariaDescribedBy, fieldCtx.describedBy);

  return (
    <div className={`ui-textarea-wrap ${className}`.trim()}>
      <textarea
        disabled={disabled}
        maxLength={maxLength}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        className={`ui-textarea-control ${isInvalid ? "ui-input-invalid" : ""}`.trim()}
        {...rest}
      />
      {typeof maxLength === "number" && typeof currentLength === "number" && (
        <div className="ui-textarea-counter" aria-live="polite">
          {currentLength} / {maxLength}
        </div>
      )}
    </div>
  );
}

export function Select({
  options,
  placeholder,
  invalid,
  disabled = false,
  className = "",
  "aria-describedby": ariaDescribedBy,
  ...rest
}: SelectProps) {
  const fieldCtx = useFieldContext();
  const isInvalid = invalid ?? fieldCtx.invalid ?? false;
  const describedBy = mergeDescribedBy(ariaDescribedBy, fieldCtx.describedBy);

  return (
    <div
      className={`ui-select-shell ${isInvalid ? "ui-input-invalid" : ""} ${
        disabled ? "ui-input-disabled" : ""
      } ${className}`.trim()}
    >
      <select
        disabled={disabled}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        className="ui-select-control"
        {...rest}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      <span className="ui-select-chevron" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none">
          <path
            d="M4 6.5L8 10.5L12 6.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
}
