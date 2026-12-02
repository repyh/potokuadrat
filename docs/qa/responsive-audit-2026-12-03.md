# QA Findings — Responsive and cross-browser coverage (#26)

Scope: `e2e/responsive.spec.ts`, `playwright.config.ts`, and the browser install
step in `.github/workflows/ci.yml`.
No changes to `src/**`. Stacked on the #96 branch because the CI job it extends
lives there.

---

## 1. What was already fine

The existing suite was clean on Firefox and WebKit before any change: **47 passed,
2 skipped** across both engines. The suite was never Chromium-locked in practice,
just never verified outside it.

So the gap was never "the tests are broken elsewhere". It was that **nothing
asserted layout at a non-desktop width**, and no run would have noticed if the
phone layout collapsed.

---

## 2. New coverage

`e2e/responsive.spec.ts`, plus three Playwright projects so each engine reports
separately instead of hiding a WebKit-only break inside a mixed result.

Viewports are the ones #26 names: **390 / 920 / 1280**.

| Check | Result |
| --- | --- |
| Photos visible in the first viewport at all three widths | pass |
| Masonry resolves 2 / 3 / 4 columns | pass |
| Pinned mobile favourites/download bar survives scroll | pass |
| Filter chips inside the first viewport | pass |
| Lightbox touch swipe advances | pass, all three engines |
| Lightbox Arrow keys + Escape | pass |
| Organizer dashboard reachable at 390 and 920 | pass |
| Settings tabs operable at 390 | pass |

Assertions are layout and interaction only. Filter, favourite, and download
behaviour is already covered on desktop; repeating it at three viewports would
triple runtime and prove nothing new.

Masonry column count is read from `data-masonry-columns` rather than asserted
against a hard-coded CSS expectation, so the component stays the source of truth.

Full suite, three engines, three consecutive runs: **63 passed, 1 skipped**
(≈1.0–1.1 min each).

---

## 3. Red-capability check

Mutating the runtime column snapshot from 2 to 3 on mobile produces
`Expected "2" / Received "3"`.

**Worth recording:** the first mutation attempt targeted
`resolveMasonryColumnCount` and produced a fully green run. That function is
covered by unit tests only — the live path is `getMasonryColumnSnapshot` via
`useSyncExternalStore` + `matchMedia`. A passing suite after a mutation means the
mutation missed, not that the test is strong. `grep -rn '<symbol>' src/` and find
the caller before trusting the result.

---

## 4. Defect found: horizontal overflow on the phone gallery

Reproducible at 390px on `/s/<slug>` in all three engines.

```
documentElement.scrollWidth = 396
documentElement.clientWidth  = 390
```

Measured chain:

| Element | left | right | width | overflow-x |
| --- | --- | --- | --- | --- |
| `.share-filter-row` | 16 | **396** | 380 | `auto` |
| `.share-toolbar` | 0 | 390 | 390 | `visible` |
| `.share-c2-page` | 0 | 390 | 390 | `visible` |

`.share-filter-row` starts at x=16 inside a toolbar that already balances its
`margin: 0 -16px` with `padding: 0 16px`. Its usable width is `390 - 16 = 374`
but it computes to 380, pushing the right edge to 396 — **6px wider than the
document**.

Effect: the page scrolls horizontally by 6px on a phone. Visually minor; it
breaks the "zero horizontal overflow" criterion and makes any full-bleed layout
measure inconsistent.

**Not fixed here.** `.css` under `src/features/**` is FE ownership. The test
records the defect and tolerates exactly 6px at phone width only, with the cause
named in a comment. Every other viewport is held to 1px. When FE fixes it, the
tolerance should be deleted, not raised.

---

## 5. Two details that cost real debugging time

Both are commented in the spec so the next person does not pay again.

1. **Touch handlers live on `.share-lightbox-stage`, not on the `<dialog>`.**
   Dispatching to the dialog bubbles nowhere and the swipe silently does nothing.
   Separately, the project needs `hasTouch: true` — without it `TouchEvent` does
   not exist in the page and dispatch fails. And `touchend` must carry the
   **final** x, because the handler measures `dx = end - start`; putting the
   start coordinate there yields `dx = 0`, below the 48px threshold.
2. **The masonry count settles after hydration.** `useSyncExternalStore` renders
   the server snapshot of 4 first, so a single read at a narrow width catches the
   wrong value. It has to be polled.

Also: `playwright.config.ts` matches spec files explicitly per project, so a new
spec file needs its own project entry. Without it the run reports
`Error: No tests found` — which looks like a broken file, not a config gap.

---

## 6. CI change

The #96 job installed Chromium only. The responsive spec needs all three engines,
so the install step now names them. Without this the PR adding the coverage would
fail in CI for a reason unrelated to the coverage.

Cost: Firefox and WebKit add to the browser download on a cache miss. The cache
key already includes the Playwright version, so this is paid once per dependency
bump.

---

## Not covered by this work

- No `src/**` edits.
- Visual regression (pixel diffing) is not attempted.
- Routes still without browser-level coverage: `/admin/settings/users`,
  `/admin/settings/audit`, `/admin/shares/new`, `/admin/shares/[id]`,
  `/admin/albums/[id]`, `/(auth)/invite`.
