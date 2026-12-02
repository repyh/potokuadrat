# Web-Wide UI/UX Heuristic & Accessibility Audit

**Branch:** `feat/ux-wide-audit-fixes`  
**Scope:** Whole site (`src/components/ui/*`, `src/app/globals.css`, `(auth)/setup|login|invite`, `admin/*`, `s/[slug]/*`)

---

## 1. Research & Evaluation Framework

This audit evaluates every user-facing surface against peer-reviewed Human-Computer Interaction (HCI) literature, accessibility standards, and empirical web usability guidelines:

1. **Nielsen, J. (1994).** *Enhancing the explanatory power of usability heuristics.* Proceedings of the SIGCHI Conference on Human Factors in Computing Systems (CHI '94). — Visibility of system status (#1), match with real world (#2), user control & freedom (#3), consistency & standards (#4), error prevention (#5), recognition rather than recall (#6), flexibility & efficiency (#7), aesthetic minimalism (#8), error recovery (#9).
2. **Shneiderman, B., Plaisant, C., Cohen, M., Jacobs, S., Elmqvist, N., & Diakopoulos, N. (2016).** *Designing the User Interface: Strategies for Effective Human-Computer Interaction* (6th ed., Pearson). — 8 Golden Rules: consistency, universal usability, informative feedback, dialogs yielding closure, error prevention, easy reversal, internal locus of control, reducing short-term memory load.
3. **W3C Recommendation (2023).** *Web Content Accessibility Guidelines (WCAG) 2.2.* — SC 1.4.11 Non-text Contrast (>= 3:1), SC 2.1.1 Keyboard, SC 2.4.1 Bypass Blocks, SC 2.4.3 Focus Order, SC 2.4.11 Focus Not Obscured (Minimum), SC 2.5.8 Target Size (Minimum >= 24x24 CSS px), SC 3.3.1/3.3.2 Error Identification & Instructions, SC 3.3.8 Accessible Authentication, SC 4.1.2 Name, Role, Value, SC 4.1.3 Status Messages.
4. **Sweller, J. (1988).** *Cognitive load during problem solving: Effects on learning.* Cognitive Science, 12(2), 257–285. — Minimizing extraneous cognitive load in dense forms and tables.
5. **Fitts, P. M. (1954) / MacKenzie, I. S. (1992).** *Fitts' law as a research and design tool in human-computer interaction.* Human-Computer Interaction, 7(1), 91–139. — Interactive control sizing and edge proximity for mouse and touch targets.
6. **Baymard Institute & Nielsen Norman Group (NN/g).** *Inline form validation, error persistence, accessible password reveal controls, and photo gallery lightbox UX.*
7. **Potokuadrat `DESIGN.md` & `src/app/design-tokens.test.ts`.** — Square geometry (no decorative radius, no `backdrop-filter`, no gradients, no stacked `box-shadow`).

---

## 2. Surface-by-Surface Audit & Fixes

| Surface | Heuristic / Standard | Finding | Fix Applied |
| --- | --- | --- | --- |
| UI Overlays (`Dialog`, `Drawer`) | WCAG 4.1.2, 2.4.3; Shneiderman #6 | Hardcoded `id="ui-dialog-title"` / `ui-drawer-title` collides when multiple dialogs mount; `aria-describedby` missing; focus not explicitly restored on close. | Replaced with `useId()` (`titleId`, `descriptionId`), wired `aria-describedby`, and added focus capture/restoration in shared `useModalDialog` hook (`src/components/ui/overlays.tsx`). |
| Form Fields (`Field`, `Input`, `Textarea`, `Select`) | WCAG 3.3.1, 3.3.2, 3.3.8; Baymard Form Usability | `Field` rendered hint/error IDs (`${htmlFor}-hint` / `-error`) without linking `aria-describedby` onto child controls; password inputs lacked show/hide visibility toggle. | Added `FieldContext` so child `Input`/`Textarea`/`Select` automatically receive `aria-describedby` and `invalid` state; added opt-in `revealPassword` toggle to `Input` (`src/components/ui/field.tsx`, `src/components/ui/input.tsx`). |
| Tabs & Breadcrumbs | WCAG 2.1.1, 4.1.2; Nielsen #7 | `Tabs` used global `tab-*` IDs without roving `tabIndex` or arrow-key navigation; `Breadcrumbs` used raw `<a>` tags triggering full-page reloads. | Added `useId()` prefixing, roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation on `Tabs`, and `next/link` in `Breadcrumbs` (`src/components/ui/navigation-data.tsx`). |
| File Dropzone | Nielsen #2 | Hardcoded placeholder loading copy `"Uploading event packet…"` leaked from an unrelated template domain. | Replaced default with `"Uploading files…"` via optional `loadingLabel` prop (`src/components/ui/file-dropzone.tsx`). |
| Global Focus & Contrast | WCAG 1.4.11, 2.4.11; DESIGN.md | Bright lime accent `--brand-accent` (`#d9ef63`) used as `:focus-visible` outline on `--paper`/`--ground` has < 3:1 non-text contrast; no bottom scroll padding for mobile sticky bars. | Switched light-surface `:focus-visible` outlines to `var(--ink)`, kept `var(--brand-accent)` on dark `--ink` chrome, and added `scroll-padding-bottom: 84px` (`src/app/globals.css`). |
| Skip Navigation | WCAG 2.4.1; Nielsen #7 | Repeated left spine (admin) and sticky topbar (client gallery) lacked skip links. | Added `.ui-skip-link` in `src/app/globals.css`, targeting `#admin-main-content` (`src/features/admin/admin-shell.tsx`) and `#share-gallery-main` (`src/features/share/share-gallery.tsx`). |
| Touch & Media-Agnostic Controls | WCAG 2.5.8; Fitts (1954); UI/UX Pillar 1 | Dismiss/close buttons were `28px`; `.share-tile-overlay` required hover on tablet viewports (`> 640px`); `.share-fav-btn`/`.share-dl-btn` borders blended into white image edges; mobile menu button (`34px`) and filter chips (`30px`) felt cramped. | Increased dismiss/close buttons to `32px` (`36px` on coarse pointers), revealed `.share-tile-overlay` under `@media (hover: none), (pointer: coarse)`, strengthened tile overlay borders, and bumped mobile menu (`40px`), filter chips (`36px`), and favorite bar button (`40px`) (`src/app/globals.css`, `src/features/share/share-gallery-wireframe.css`). |
| Lightbox Preview | NN/g Lightbox UX; Nielsen #1, #3, #7; WCAG 4.1.3 | No per-photo loading/error state (previous image could flash before next frame or fail silently); no swipe gestures on touch screens; empty stage click outside `<img>` did not close; only Left/Right arrows supported. | Keyed image state with `"Loading photo…"` indicator and `"Preview unavailable"` + Retry/Download recovery, added horizontal swipe gestures, stage-background click-to-close, `Home`/`End`/`F` shortcuts, polite live announcements, and focus restoration (`src/features/share/share-lightbox.tsx`). |
| Client Gallery Toolbar & Gate | WCAG 2.1.1, 3.3.1, 4.1.3; Nielsen #4; Baymard | Filter `role="tablist"` lacked roving arrow-key navigation; mobile drawer stayed open on `Escape`; status changes were silent to screen readers; password gate didn't clear validation errors on edit or offer password reveal. | Added roving `ArrowLeft`/`ArrowRight`/`Home`/`End` on filter tabs, `Escape` handling with focus return on mobile drawer, live status region, inline password error clearing, and `revealPassword` across `login`, `invite`, `setup`, `new-share`, and `share-access-gate`. |
| Admin Sidebar Icons & UI Deduplication | Nielsen #4 (Consistency & Standards); DRY | Admin spine used square dots instead of recognizable navigation icons; 5 separate `formatBytes` helpers and 15+ duplicate inline SVG icons existed across features. | Replaced sidebar dots with `react-icons/lu` icons (`src/features/admin/admin-shell.tsx`), consolidated byte formatting into `src/contracts/format.ts`, and unified duplicate inline SVGs on `react-icons/lu`. |
| Settings & Drive Layout Parity | Nielsen #4 (Consistency & Standards); C.R.A.P. | `DriveView` and `SettingsForm` diverged visually from the shared `<Fieldset>` (`ui-fieldset`) section rhythm used on other `/admin` screens. | Wrapped `DriveView` (`src/features/admin/drive-view.tsx`) and `SettingsForm` (`src/features/admin/settings-form.tsx`) in `.admin-settings-sections` + `<Fieldset>` sections and enabled `revealPassword` on account password fields. |

---

## 3. Surfaces Reviewed with No Changes Required

- **Admin Dashboard Overview, Albums, Drives & Subset Picker (`admin-shell.tsx`, `albums-view.tsx`, `drive-view.tsx`, `share-photo-picker.tsx`)**: Clear hierarchy, tabular numerals, explicit loading/error/empty states, confirmation dialogs (`ShareRevokeDialog`) on destructive actions, and descriptive button labels.
- **Admin Audit Viewer (`audit-log-view.tsx`)**: Table rows implement keyboard activation (`tabIndex={0}` + `Enter`/`Space` + `aria-selected`) alongside sticky Change Detail inspector and resettable filters.
- **Users Management & Settings (`users-management-view.tsx`, `settings-form.tsx`)**: Dedicated confirmation dialogs for password reset and member removal, WCAG AA contrast guard on brand accent colors, and upload-only logo validation.
