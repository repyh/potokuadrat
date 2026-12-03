# QA Findings — Responsive and cross-browser coverage (#26)

Scope: `e2e/responsive.spec.ts`, `playwright.config.ts`, the browser install step
in `.github/workflows/ci.yml`, the README install line, and one CSS declaration
under `src/features/share/`. Stacked on #96, whose CI job this extends.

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

## 4. Defect found and fixed: horizontal overflow on the phone gallery

At 390px on `/s/<slug>`, measured on the production build in Chromium:

```
documentElement.scrollWidth = 415
documentElement.clientWidth  = 390
```

`.share-filter-row` measured 399px — its own nowrap content, four chips
(69 + 101 + 118 + 93) plus three 6px gaps — starting at x=16, so its right edge
landed at 415. The row is a flex item of a column toolbar and stretch did not pin
it to the toolbar's 358px content box: the row took its max-content width, so its
own `overflow-x: auto` never engaged (`scrollWidth === clientWidth === 399`). The
last chip was clipped, and because `body { overflow-x: hidden }`
(`globals.css:53`) propagates to the viewport, it could not be scrolled to.

`min-width: 0` on the row changed nothing. `max-width: 100%` does: the row drops
to 358px inside the toolbar, the chips scroll within it, and the document returns
to 390px. Fixed in `src/features/share/share-gallery-wireframe.css` (the <=760px
block), with the reason in a comment.

The spec is held to 1px at every viewport now; the phone tolerance is gone.

Recorded because the first write-up got this wrong: it blamed the toolbar's
`margin: 0 -16px` / `padding: 0 16px` balance and a 374px usable width, and read
6px. The row was never constrained at all, and the overflow was 25px. The numbers
above are the measured production build.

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

- The only `src/**` change is the `max-width` on `.share-filter-row`; no behaviour,
  data, or contract changed.
- Visual regression (pixel diffing) is not attempted.
- Routes still without browser-level coverage: `/admin/settings/users`,
  `/admin/settings/audit`, `/admin/shares/new`, `/admin/shares/[id]`,
  `/admin/albums/[id]`, `/(auth)/invite`.
