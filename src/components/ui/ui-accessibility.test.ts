import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  Dialog,
  Drawer,
  Field,
  FileDropzone,
  Input,
  Select,
  Tabs,
  Textarea,
} from "./index";

function renderComponent<P extends { children?: ReactNode }>(
  component: ComponentType<P>,
  props: Omit<P, "children">,
  ...children: ReactNode[]
) {
  return createElement(
    component as ComponentType<Omit<P, "children">>,
    props,
    ...children,
  );
}

describe("UI primitive accessibility contracts", () => {
  it("gives Dialog and Drawer unique title/description IDs and wires aria-describedby", () => {
    const markup = renderToStaticMarkup(
      createElement(
        "div",
        null,
        renderComponent(
          Dialog,
          {
            open: false,
            onClose: () => {},
            title: "First dialog",
            description: "Confirm action.",
          },
          createElement("p", null, "Body one"),
        ),
        renderComponent(
          Drawer,
          {
            open: false,
            onClose: () => {},
            title: "First drawer",
            description: "Drawer notes.",
          },
          createElement("p", null, "Body two"),
        ),
      ),
    );

    const labelledByMatches = [...markup.matchAll(/aria-labelledby="([^"]+)"/g)].map(
      (match) => match[1],
    );
    const describedByMatches = [...markup.matchAll(/aria-describedby="([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(labelledByMatches).toHaveLength(2);
    expect(new Set(labelledByMatches).size).toBe(2);
    expect(describedByMatches).toHaveLength(2);
    expect(markup).toContain(`id="${describedByMatches[0]}"`);
    expect(markup).toContain(`id="${describedByMatches[1]}"`);
  });

  it("propagates hint and error aria-describedby + aria-invalid from Field to Input, Textarea, and Select", () => {
    const hintMarkup = renderToStaticMarkup(
      createElement(
        "div",
        null,
        renderComponent(
          Field,
          { htmlFor: "f-input", label: "Title", hint: "Short name." },
          createElement(Input, { id: "f-input" }),
        ),
        renderComponent(
          Field,
          { htmlFor: "f-area", label: "Note", hint: "Visible to guests." },
          createElement(Textarea, { id: "f-area" }),
        ),
        renderComponent(
          Field,
          { htmlFor: "f-select", label: "Sort", hint: "Default sort." },
          createElement(Select, {
            id: "f-select",
            options: [{ value: "manual", label: "Manual" }],
          }),
        ),
      ),
    );

    expect(hintMarkup).toContain('aria-describedby="f-input-hint"');
    expect(hintMarkup).toContain('aria-describedby="f-area-hint"');
    expect(hintMarkup).toContain('aria-describedby="f-select-hint"');

    const errorMarkup = renderToStaticMarkup(
      renderComponent(
        Field,
        { htmlFor: "f-err", label: "Password", error: "Minimum 12 characters." },
        createElement(Input, { id: "f-err", type: "password", revealPassword: true }),
      ),
    );

    expect(errorMarkup).toContain('aria-describedby="f-err-error"');
    expect(errorMarkup).toContain('aria-invalid="true"');
    expect(errorMarkup).toContain('aria-label="Show password"');
    expect(errorMarkup).toContain('aria-pressed="false"');
  });

  it("renders unique Tabs IDs with roving tabIndex", () => {
    const tabs = [
      { id: "branding", label: "Branding", content: createElement("p", null, "Brand") },
      { id: "security", label: "Security", content: createElement("p", null, "Sec") },
    ];
    const markup = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(Tabs, {
          ariaLabel: "Group one",
          tabs,
          activeId: "branding",
          onChange: () => {},
        }),
        createElement(Tabs, {
          ariaLabel: "Group two",
          tabs,
          activeId: "security",
          onChange: () => {},
        }),
      ),
    );

    const tabIds = [
      ...markup.matchAll(/role="tab"[^>]*id="([^"]+)"|id="([^"]+)"[^>]*role="tab"/g),
    ].map((m) => m[1] ?? m[2]);
    expect(tabIds.length).toBe(4);
    expect(new Set(tabIds).size).toBe(4);
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('tabindex="-1"');
  });

  it("uses domain-neutral loading copy on FileDropzone", () => {
    const defaultLoading = renderToStaticMarkup(
      createElement(FileDropzone, {
        id: "dz",
        label: "Upload logo",
        hint: "PNG or WebP",
        files: [],
        loading: true,
        onAddFiles: () => {},
        onRemoveFile: () => {},
      }),
    );

    expect(defaultLoading).toContain("Uploading files…");
    expect(defaultLoading).not.toContain("event packet");

    const customLoading = renderToStaticMarkup(
      createElement(FileDropzone, {
        id: "dz-custom",
        label: "Upload logo",
        hint: "PNG or WebP",
        files: [],
        loading: true,
        loadingLabel: "Uploading logo…",
        onAddFiles: () => {},
        onRemoveFile: () => {},
      }),
    );

    expect(customLoading).toContain("Uploading logo…");
  });
});
