# Interaction foundation and usage telemetry: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the shared interaction pieces every redesigned screen will use, plus first-party usage telemetry. Telemetry goes first so it records the current app as a baseline.

**Architecture:** Two pull requests, each on its own branch cut fresh from `main` (AGENTS.md).
- **Part A (`usage-telemetry`):** a `usage_events` table in both stores, one rate-limited ingest route, and a client `track()` queue that posts in batches and uses `sendBeacon` on page hide. It adds page views and web vitals and nothing else; feature events arrive with each screen batch.
- **Part B (`interaction-foundation`):** motion tokens, Sheet v2, Undo and held sends, the rolling number, the celebration, live-refresh constants and view transitions. One toast system replaces the admin snackbar. A test-only lab page (the canvas's Main board) gives e2e something to drive before any screen uses these pieces.

Logic lives in pure modules tested with vitest, which runs in the `node` environment with no DOM. Behaviour in the browser is tested with Playwright.

**Tech Stack:** Next 16.4.6 App Router, React 19.3 (`ViewTransition` and `addTransitionType` from `react`), TanStack Query 5, sonner 2.0.8, vitest 5, Playwright 1.63. **No new dependencies.**

**Spec:** `docs/superpowers/specs/2026-12-09-interactive-ux-design.md` ("Phase 1: Foundation", "Telemetry", "Calls I made"). The interaction board is `docs/design/m3/interactive/Main.dc.html`.

**Later plans (not this one):**
- Plan 2: Today, with attendance that has no times and "Request a fix".
- Plan 3: Feed and the Feedback board.

Both build on the names this plan produces. The admin "Usage" view is not drawn on the canvas yet, so it is out of scope here. It needs a board and owner approval first (AGENTS.md: "If a state is not drawn, draw it on the canvas first").

## Global Constraints

- New dependencies: none. ("No `motion`, `vaul`, `cmdk`, `posthog-js` or Speed Insights.")
- Every Store change goes in both `lib/jsonstore.ts` and `lib/pgstore.ts`, with a case in `tests/store/contract.ts`.
- API routes parse bodies with `readJSON`, apply limits with `enforce` (`lib/guard.ts`), and add their limits to `LIMITS` in `lib/config.ts`.
- Client calls go through `lib/fetcher.ts` (`send`, `readError`, `fetchJSON`). There are two exceptions, and each needs a comment in the code:
  - the telemetry beacon or keepalive post, which is fire-and-forget and must not invalidate caches;
  - the keepalive flush of held sends on page hide.
- Telemetry:
  - Actors are pseudonymous: an HMAC of the email with a server secret, never the email or id.
  - Props come from a per-event allow-list. No free text, amounts, reasons, bills or photos.
  - **Nothing at all is sent from `/grievances`, `/speak-up` or `/admin/speak-up`, including page views and vitals.**
  - Rows are kept 180 days.
- `prefers-reduced-motion: reduce`: everything still works, but only opacity fades. No transforms, springs or confetti.
- Springs apply only to position and size. Colour and opacity use a plain ease and never bounce.
- Undo has two modes:
  - **instant** (only affects you): write now, and write a reversal on Undo;
  - **held** (reaches someone else): no write until the 5 s toast expires, flushed with `keepalive` on page hide.
- Claims never get Undo (they are decided once).
- Copy follows the boards: no explainer copy, sentence case. Toasts read like "Waving at Priya…", with a button labelled exactly `Undo`.
- iOS Safari home-screen app:
  - `navigator.vibrate` doesn't exist, so don't call it;
  - inputs are 16 px or larger;
  - use `dvh` and the safe-area insets.

## Review Focus

1. **The page is hidden or closed during a held send's 5 s.** The action must still be sent exactly once, using `fetch(…, { keepalive: true })`. Pinned by `held.test.ts › flushAll commits each pending send once` and `e2e/lab.spec.ts › a held send still goes out when the page is hidden`.
2. **`pagehide` and `visibilitychange` both fire** (iOS sends both). No duplicate commit and no duplicate telemetry batch. Pinned by `held.test.ts › a second flushAll is a no-op` and `usage-queue.test.ts › flush twice posts once`.
3. **Speak up leaks through a late event.** INP can report on page hide while the URL is already `/grievances`, and events queued on `/feed` might be posted from `/grievances`. A blocked route is dropped both at `track()` and on the server; earlier queued events stay as they were. Pinned by `usage.test.ts › normalizeRoute blocks Speak up paths`, the route test in Task A3, and `e2e/usage.spec.ts › Speak up sends nothing`.
4. **An instant action fails on the server.** The optimistic change rolls back, an error toast shows the server's message, no Undo is offered, and a `mutation_error` event is tracked. Pinned by `e2e/lab.spec.ts › a failed instant action rolls back without Undo`.
5. **Dragging inside a sheet's scrolling content.** Only the handle drags. Scrolling the content never closes the sheet, and from 1100 px (dialog) there's no drag at all. Pinned by `sheet-drag.test.ts` and `e2e/lab.spec.ts › the sheet closes from the handle, not from scrolling`.

---

## Part A: usage telemetry (branch `usage-telemetry`)

### Task A1: Event rules shared by client and server

**Files:**
- Create: `lib/usage.ts` (no Node imports; imported by both client and server)
- Test: `tests/unit/usage.test.ts`

**Interfaces:**
- Produces:
  - `FEATURES`, a readonly tuple: `"today","feed","feedback","days","snacks","browse","steps","people","notifications","event","events","account","wifi","help","claims","devices","signin","admin_today","admin_review","admin_people","admin_claims","admin_publish","admin_office","admin_wifi","admin_devices"`. There is no Speak up feature, by design.
  - `type Feature = (typeof FEATURES)[number]`.
  - `USAGE_EVENTS`: an allow-list of event name → `{ [prop]: readonly string[] | "number" }`. Every listed prop is required and no others are allowed:
    - `page_view: {}`
    - `web_vital: { metric: ["INP","LCP","CLS","FCP","TTFB"], value: "number", rating: ["good","needs-improvement","poor"] }`
    - `undo: { feature: FEATURES }`
    - `held_send: { feature: FEATURES, outcome: ["sent","undone"] }`
    - `mutation_error: { feature: FEATURES }`
  - `type UsageEventName = keyof typeof USAGE_EVENTS`.
  - `type UsageEventInput = { name: UsageEventName; route: string; props: Record<string, string | number> }`.
  - `isBlockedRoute(path: string): boolean`.
  - `normalizeRoute(path: string): string | null`.
  - `cleanEvent(raw: unknown): UsageEventInput | null`.
  - `MAX_BATCH = 50`, `RETENTION_DAYS = 180`.
  - `shouldPrune(now: number, lastPrunedAt: number): boolean`, true once 24 h have passed.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { cleanEvent, isBlockedRoute, normalizeRoute, shouldPrune } from "@/lib/usage";

describe("usage rules", () => {
  it("normalizeRoute blocks Speak up paths", () => {
    for (const p of ["/grievances", "/grievances/abc", "/speak-up", "/admin/speak-up", "/admin/speak-up?tab=fb", "/api/usage"]) {
      expect(isBlockedRoute(p)).toBe(true);
      expect(normalizeRoute(p)).toBeNull();
    }
  });
  it("normalizeRoute strips query and ids", () => {
    expect(normalizeRoute("/feed?filter=event#x")).toBe("/feed");
    expect(normalizeRoute("/feed/events/3f2b9c1e-8a7d-4c1b-9e2f-0a1b2c3d4e5f")).toBe("/feed/events/[id]");
    expect(normalizeRoute("/claims/k9x2m4p8q7")).toBe("/claims/[id]");
    expect(normalizeRoute("/Days")).toBe("/days");
    expect(normalizeRoute("/")).toBe("/");
    expect(normalizeRoute("/feed/<script>")).toBeNull();
  });
  it("cleanEvent keeps only allow-listed names and props", () => {
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "snacks" } })).toEqual({ name: "undo", route: "/snacks", props: { feature: "snacks" } });
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "snacks", note: "hi" } })).toBeNull();
    expect(cleanEvent({ name: "undo", route: "/snacks", props: {} })).toBeNull();
    expect(cleanEvent({ name: "undo", route: "/snacks", props: { feature: "speakup" } })).toBeNull();
    expect(cleanEvent({ name: "steal", route: "/", props: {} })).toBeNull();
    expect(cleanEvent({ name: "page_view", route: "/grievances", props: {} })).toBeNull();
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: 183.6, rating: "good" } })).toEqual({ name: "web_vital", route: "/", props: { metric: "INP", value: 184, rating: "good" } });
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: -1, rating: "good" } })).toBeNull();
    expect(cleanEvent({ name: "web_vital", route: "/", props: { metric: "INP", value: Infinity, rating: "good" } })).toBeNull();
  });
  it("prunes at most once a day", () => {
    const day = 86_400_000;
    expect(shouldPrune(day, 0)).toBe(true);
    expect(shouldPrune(day - 1, 0)).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/usage.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `lib/usage.ts`.**
  - Blocked prefixes: `/grievances`, `/speak-up`, `/admin/speak-up`, `/api`. A path is blocked when it equals the prefix or continues with `/` or `?`.
  - `normalizeRoute` does the following, in order:
    1. Drop `?` and `#`, and lowercase the path.
    2. Return null if the path is blocked.
    3. Replace each segment that is a UUID, or is 8 or more characters mixing letters and digits, with `[id]`.
    4. Return null unless the result matches `^/[a-z0-9\-/\[\]]{0,80}$`.
  - A number prop must be finite and between 0 and 600,000, and is rounded with `Math.round`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(usage): allow-listed telemetry events and route rules`.

### Task A2: `usage_events` in both stores

**Files:**
- Modify: `lib/types.ts`: add `UsageEventRow` and three `Store` methods.
- Modify: `lib/jsonstore.ts`: add `usageEvents` to `DB` and to `empty()`, plus the methods.
- Modify: `lib/pgstore.ts`: add the table and index to `SCHEMA`, a row mapper, and the methods.
- Test: `tests/store/contract.ts`: a new `describe("usage events")`.

**Interfaces:**
- Consumes: `UsageEventName` from Task A1.
- Produces:
  - `type UsageEventRow = { id: string; at: string; actor: string; name: UsageEventName; route: string; props: Record<string, string | number> }`.
  - `addUsageEvents(rows: UsageEventRow[]): Promise<void>`. Empty input is a no-op. Postgres uses one multi-row INSERT.
  - `listUsageEvents(fromIso: string, limit: number): Promise<UsageEventRow[]>`: rows with `at >= fromIso`, newest first.
  - `pruneUsageEvents(beforeIso: string): Promise<number>`: deletes rows with `at < beforeIso` and returns the count.
- Postgres:

```sql
CREATE TABLE IF NOT EXISTS usage_events (
  id text PRIMARY KEY, at timestamptz NOT NULL, actor text NOT NULL, name text NOT NULL,
  route text NOT NULL, props jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS usage_events_at_idx ON usage_events (at);
```

  It is named `usage_events`, not `events`, which already holds Feed calendar events.

- [ ] **Step 1: Write the failing contract test**

```ts
describe("usage events", () => {
  it("stores batches, lists newest first from a time, and prunes old rows", async () => {
    const row = (id: string, at: string) => ({ id, at, actor: "a1b2", name: "page_view" as const, route: "/feed", props: {} });
    await store.addUsageEvents([]);
    await store.addUsageEvents([row("u1", iso()), row("u2", iso(60_000)), row("u3", iso(120_000))]);
    expect((await store.listUsageEvents(iso(60_000), 10)).map((r) => r.id)).toEqual(["u3", "u2"]);
    expect((await store.listUsageEvents(iso(), 1)).map((r) => r.id)).toEqual(["u3"]);
    expect(await store.pruneUsageEvents(iso(60_000))).toBe(1);
    expect(await store.pruneUsageEvents(iso(60_000))).toBe(0);
    expect((await store.listUsageEvents(iso(), 10)).map((r) => r.id)).toEqual(["u3", "u2"]);
  });
  it("keeps props as given", async () => {
    await store.addUsageEvents([{ id: "v", at: iso(), actor: "x", name: "web_vital", route: "/", props: { metric: "INP", value: 184, rating: "good" } }]);
    expect((await store.listUsageEvents(iso(), 1))[0]).toMatchObject({ actor: "x", props: { metric: "INP", value: 184, rating: "good" } });
  });
});
```

  Postgres returns `at` as a Date. The mapper returns `toISOString()`, so both stores give identical strings.

- [ ] **Step 2: Run** `npx vitest run tests/store/json-store.test.ts`. Expected: FAIL (`store.addUsageEvents is not a function`).
- [ ] **Step 3: Implement** in `lib/types.ts`, `lib/jsonstore.ts` and `lib/pgstore.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/store` and `npm run typecheck`. Expected: PASS and exit 0. With `TEST_DATABASE_URL` set (AGENTS.md, local Postgres), the Postgres contract passes too.
- [ ] **Step 5: Commit** `feat(usage): usage_events table in both stores`.

### Task A3: Pseudonymous actor and the ingest route

**Files:**
- Create: `lib/usage-actor.ts` (server only)
- Create: `app/api/usage/route.ts`
- Modify: `lib/config.ts`: add `usageUser: { max: 30, windowMs: MIN }` to `LIMITS`.
- Test: `tests/unit/usage-actor.test.ts`, `e2e/usage.spec.ts` (API part)

**Interfaces:**
- Consumes:
  - `cleanEvent`, `MAX_BATCH`, `RETENTION_DAYS` and `shouldPrune` from Task A1;
  - the store methods from Task A2;
  - `currentUser()` from `lib/auth.ts`;
  - `readJSON` and `badRequest` from `lib/http.ts`;
  - `enforce` from `lib/guard.ts`.
- Produces:
  - `usageActor(email: string): string`: 32 lowercase hex characters, HMAC-SHA256 of `"usage-v1:" + email.trim().toLowerCase()`. The key is:
    - `USAGE_SECRET` if it is set;
    - else HMAC-SHA256(`SESSION_SECRET`, `"usage-key-v1"`);
    - else a per-process random key (local dev only).
  - `POST /api/usage` with body `{ events: unknown[] }`:
    - signed out → **204**, nothing stored;
    - rate limited per actor → 429;
    - bad body, not an array, or more than `MAX_BATCH` events → 400;
    - otherwise it stores every event that passes `cleanEvent`, with `at` = server time, `id` from `id()` in `lib/store.ts`, and actor = `usageActor(email)`, then returns 204.
  - After storing, if `shouldPrune(now, lastPrunedAt)`, it calls `pruneUsageEvents(now − RETENTION_DAYS days)`, with `lastPrunedAt` kept at module level. A failed prune is caught and logged; the request still returns 204.

- [ ] **Step 1: Write the failing unit test**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("usageActor", () => {
  beforeEach(() => { vi.resetModules(); delete process.env.USAGE_SECRET; process.env.SESSION_SECRET = "s1"; });
  it("is stable per person, case-insensitive, and never contains the email", async () => {
    const { usageActor } = await import("@/lib/usage-actor");
    const a = usageActor("Priya@innovinlabs.com");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(usageActor("priya@innovinlabs.com ")).toBe(a);
    expect(usageActor("ravi@innovinlabs.com")).not.toBe(a);
    expect(a).not.toContain("priya");
  });
  it("changes with the secret", async () => {
    const first = (await import("@/lib/usage-actor")).usageActor("p@innovinlabs.com");
    vi.resetModules(); process.env.USAGE_SECRET = "other";
    expect((await import("@/lib/usage-actor")).usageActor("p@innovinlabs.com")).not.toBe(first);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/usage-actor.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/usage-actor.ts`. Read the secret when called, not when the module loads, so tests can swap it.
- [ ] **Step 4: Write the e2e API tests** in a new `e2e/usage.spec.ts`, using `signInEmployee` and `page.request`:
  - `"usage ingest: signed out is dropped"`: a fresh `request.newContext()` posts one valid event and gets 204.
  - `"usage ingest: rejects bad batches"`: `{}` → 400; `{ events: "x" }` → 400; 51 events → 400.
  - `"usage ingest: stores valid events and drops Speak up ones"`: signed in, post `[{name:"page_view",route:"/feed",props:{}},{name:"page_view",route:"/grievances",props:{}}]` and expect 204.

  The stored rows can't be read through the UI yet. That a valid event is kept and a blocked one dropped is already covered by `cleanEvent` (A1) and the contract test (A2). This test proves only the HTTP contract.
- [ ] **Step 5: Implement `app/api/usage/route.ts`.**
- [ ] **Step 6: Run** `npm run typecheck`, `npm test` and `npx playwright test usage.spec.ts --project=desktop`. Expected: all pass.
- [ ] **Step 7: Commit** `feat(usage): pseudonymous ingest route with daily pruning`.

### Task A4: Client queue, `track()`, page views and web vitals

**Files:**
- Create: `lib/usage-queue.ts`: a pure queue, no `window`.
- Create: `lib/usage-client.ts`: `track()`, the browser wiring.
- Create: `components/usage.tsx`: `<Usage />` with page views and `useReportWebVitals` (from `next/web-vitals`).
- Modify: `app/layout.tsx`: render `<Usage />` inside `<Providers>`.
- Modify: `components/help/help-page.tsx`: add the answer below.
- Test: `tests/unit/usage-queue.test.ts`, `e2e/usage.spec.ts` (client part)

**Interfaces:**
- Consumes: `UsageEventInput`, `UsageEventName`, `cleanEvent`, `normalizeRoute` and `MAX_BATCH` from Task A1.
- Produces:
  - `createUsageQueue(o: { post(batch: UsageEventInput[], viaBeacon: boolean): void; maxBatch?: number; flushMs?: number; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void })`, returning `{ add(e: UsageEventInput): void; flush(viaBeacon: boolean): void; size(): number }`.
    - Defaults: `maxBatch = MAX_BATCH`, `flushMs = 10_000`.
    - Reaching `maxBatch` flushes at once.
    - `flush` with an empty queue posts nothing.
  - `track(name: UsageEventName, props?: Record<string, string | number>): void`. It is a no-op on the server, and when `normalizeRoute(location.pathname)` is null or `cleanEvent` rejects the event.
    - Ordinary flushes post with `fetch("/api/usage", { method: "POST", keepalive: true, … })`, not `send()`: `send()` would invalidate the workspace and notification caches every 10 s.
    - `pagehide`, and `visibilitychange` to hidden, flush with `navigator.sendBeacon` and a JSON Blob.
    - A 429 or a network error drops the batch. Nothing is retried.
  - The Help answer (exact copy from `HelpPhone.dc.html`): q `"What does inhouse measure?"`, a `"Which screens and buttons get used, counted as totals, so we can improve the app. It uses a code instead of your name, admins only ever see totals, nothing is kept after 180 days, and nothing at all is measured on Speak up."`

- [ ] **Step 1: Write the failing queue tests**, using fake timers through `setTimer` and `clearTimer`:
  - `"posts after flushMs with everything queued"`;
  - `"posts at once at maxBatch and starts a new batch"` (with `maxBatch: 3`, adding 4 posts one batch of 3, then 1 after the timer);
  - `"flush twice posts once"`;
  - `"flush(true) passes viaBeacon"`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/usage-queue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/usage-queue.ts`, `lib/usage-client.ts` and `components/usage.tsx`.
  - Page view: `useEffect` on `usePathname()` calls `track("page_view")`.
  - Vitals: `track("web_vital", { metric: m.name, value: m.value, rating: m.rating })`. For CLS, send `value * 1000`, so the allow-list stays a non-negative number.
- [ ] **Step 4: Write the e2e client tests** in `e2e/usage.spec.ts`. Collect `/api/usage` request bodies with `page.on("request")`; beacons show up as requests in Chromium.
  - `"a page view is sent on page hide"`: sign in, go to `/feed`, run `window.dispatchEvent(new Event("pagehide"))`, and expect a posted batch containing `{ name: "page_view", route: "/feed" }`.
  - `"Speak up sends nothing"`: sign in, `page.goto("/grievances")`, type in the text box, dispatch `pagehide`, wait 1 s, then `page.goto("/feed")` and dispatch `pagehide` again. No posted batch contains an event whose `route` starts with `/grievances`, and the `/feed` page view still arrives (proof the collector was listening).
- [ ] **Step 5: Run** `npx playwright test usage.spec.ts`, which covers both projects. Expected: PASS.
- [ ] **Step 6: Commit** `feat(usage): batched client tracking, page views and web vitals`.

### Task A5: Part A gate and PR

- [ ] **Step 1:** `npm run typecheck`. Check the exit code is 0.
- [ ] **Step 2:** `npm test`, with `TEST_DATABASE_URL` set for the Postgres contract.
- [ ] **Step 3:** `npx playwright test`, the full run. Then run again with `E2E_DATABASE_URL`, because this part touched SQL and the store.
- [ ] **Step 4:** Push `usage-telemetry` and open a PR titled "Usage telemetry (baseline)". The PR body must:
  - list the allow-listed events;
  - say that `USAGE_SECRET` should be set in Vercel before merge;
  - note that the Usage view needs a board.

  No attribution lines (owner rule). **Pushing, opening and merging each need the owner's go-ahead.**

---

## Part B: interaction foundation (branch `interaction-foundation`, cut from `main` after Part A merges)

### Task B1: Motion tokens, reduced motion, and one toast system

**Files:**
- Modify: `app/m3.css`:
  - New tokens on `:root`:
    - `--m3-spring: linear(0,.009,.035 2.1%,.141 4.4%,.723 12.9%,.938 16.7%,1.017 19.4%,1.067,1.099 24.3%,1.108 26%,1.1 27.8%,1.078 30.1%,1.003 37.5%,.988 41.4%,.983 45.1%,.993 56%,1)`. This is the curve on the Main board.
    - `--m3-dur-fast: 300ms` (chips, toggles), `--m3-dur: 500ms` (cards), `--m3-dur-slow: 800ms` (whole screens).
    - `--m3-fade: cubic-bezier(.2,0,0,1)` for opacity and colour.
  - `.m3-enter`: a `@starting-style` entry, from `opacity:0; transform:translateY(8px) scale(.98)`, with a transition on `transform var(--m3-dur) var(--m3-spring), opacity 200ms var(--m3-fade)`.
  - `@keyframes m3-drain { from { width:100% } to { width:0 } }`.
  - Replace the existing reduced-motion block (`app/m3.css:109-111`) with: transforms none, and animations and transitions limited to `opacity 150ms`.
- Modify: `components/ui/sonner.tsx` positions the Toaster by screen width, using `matchMedia("(min-width: 768px)")` inside `useSyncExternalStore`:
  - `"bottom-left"` on desktop;
  - `"bottom-center"` on phones, with `mobileOffset={{ bottom: "calc(96px + env(safe-area-inset-bottom))" }}` so it clears `.m3-bottom`. Check the prop name against `node_modules/sonner/dist/index.d.ts` for 2.0.8.

  Remove `position="top-center"` from `app/layout.tsx`.
- Modify: `components/admin-app/ui.tsx`: `useSnack()` returns `(text: string) => toast(text)`, and `SnackProvider` and its DOM are deleted. Modify: `components/admin-app/shell.tsx`: drop the `SnackProvider` wrapper. The 20 call sites stay unchanged.
- Delete the `.m3a-snack` CSS rule.
- Test: `e2e/lab.spec.ts` (created in Task B2; this task adds its first test to `e2e/admin-app.spec.ts`)

**Interfaces:**
- Produces: the CSS custom properties above, the class `.m3-enter`, the keyframe `m3-drain`, and `useSnack()` with the same signature as before.

- [ ] **Step 1: Write the failing test** in `e2e/admin-app.spec.ts`: `"admin messages use the shared toast"`. Do any admin action that calls `useSnack` today (for example, saving tea and snack times on `/admin/office`). Then expect `page.locator("[data-sonner-toast]")` to contain the same text, and `.m3a-snack` to have count 0.
- [ ] **Step 2: Run** `npx playwright test admin-app.spec.ts --project=desktop -g "shared toast"`. Expected: FAIL.
- [ ] **Step 3: Implement** the CSS, Toaster and snackbar changes.
- [ ] **Step 4: Run** `npx playwright test admin-app.spec.ts` (both projects) and `npm run typecheck`. Expected: PASS. Existing specs that find toasts by text must still pass.
- [ ] **Step 5: Commit** `feat(m3): motion tokens, calm reduced motion, one toast system`.

### Task B2: Held sends, instant actions with Undo, and the lab page

**Files:**
- Create: `lib/held.ts`: the pure held-send queue.
- Create: `components/m3/undo-toast.tsx`: `showUndoToast`.
- Create: `lib/actions.ts` (`"use client"`): `useInstantAction` and `useHeldSend`.
- Create: `app/lab/page.tsx` and `components/lab/lab-page.tsx`: the Main board's sections, built with the real primitives. The page returns `notFound()` unless `process.env.INHOUSE_LAB === "1"`.
- Create: `app/api/lab/route.ts`, gated the same way (404 otherwise):
  - `POST` and `PATCH` record `{ method, json, at }` in a module array and return 200, or 409 when `json.fail === true`;
  - `GET` returns the array;
  - `DELETE` clears it.
- Modify: `playwright.config.ts`: add `INHOUSE_LAB: "1"` to `serverEnv`.
- Test: `tests/unit/held.test.ts`, `e2e/lab.spec.ts`

**Interfaces:**
- Consumes: `track` from Task A4, `Feature` from Task A1, and `send` and `readError` from `lib/fetcher.ts`.
- Produces:
  - `type HeldRequest = { url: string; method: "POST" | "PATCH" | "DELETE"; json?: unknown }`.
  - `createHeldSends(o: { commit(req: HeldRequest, keepalive: boolean): Promise<boolean>; delayMs?: number; setTimer?; clearTimer? })`, returning `{ hold(key: string, req: HeldRequest, onSent?: (ok: boolean) => void): void; undo(key: string): boolean; flushAll(): void; pending(): string[] }`.
    - `delayMs` defaults to 5000.
    - Holding a key that's already pending replaces the pending request: the last intent wins and the first is never sent.
    - `flushAll` commits each pending send once, with `keepalive = true`.
  - `showUndoToast(o: { text: string; heldMs?: number; onUndo: () => void }): string | number` returns the sonner id. With `heldMs` set, it draws a bar draining over `heldMs` (`animation: m3-drain linear`). The button label is exactly `Undo`.
  - `useInstantAction<V, D>(o: { feature: Feature; queryKey: QueryKey; request: (v: V) => HeldRequest; apply: (data: D | undefined, v: V) => D | undefined; reverse: (v: V) => V | null; message: (v: V) => string }): (v: V) => void`. In order:
    1. Snapshot the query data, then `setQueryData(apply)`.
    2. Send the request with `send()`.
    3. On success, show `showUndoToast({ text: message(v) })`. Undo applies `reverse(v)` the same way, with no Undo on the reversal, and tracks `undo`.
    4. On failure, restore the snapshot, call `toast.error(await readError(res))`, track `mutation_error`, and offer no Undo.
    5. Afterwards, invalidate `queryKey`.

    Each call is independent: there is no shared `isPending`, so rows never disable each other.
  - `useHeldSend<V, D = unknown>(o: { feature: Feature; key: (v: V) => string; request: (v: V) => HeldRequest; message: (v: V) => string; queryKey?: QueryKey; apply?: (data: D | undefined, v: V) => D | undefined; onSent?: (v: V) => void }): (v: V) => void`.
    - It applies the change optimistically, holds the send for 5000 ms and shows `showUndoToast({ heldMs: 5000 })`.
    - Undo restores the snapshot and tracks `held_send` with outcome `undone`.
    - When the send goes out, it tracks `held_send` with outcome `sent`. If the send fails, it restores the snapshot and shows an error toast.
    - The module has one queue for the whole app. Its `pagehide`/`visibilitychange` listener calls `flushAll()`. A keepalive commit uses `fetch(url, { method, keepalive: true, headers, body })`, with a comment explaining why it isn't `send()`.
  - The lab page has these sections, using the copy from `Main.dc.html`:
    - "Instant, with Undo": snack-pick tiles that POST `{ pick }` to `/api/lab`, plus a "Fail next" checkbox that sends `fail: true`.
    - "Held until the toast goes": a Wave button for "Priya R." that sends `{ wave: "priya" }`. The toast reads `Waving at Priya…`.
    - "Sheets you can drag", "Numbers that roll" and "Celebrate rare wins only": empty containers that Tasks B3 and B4 fill.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/held.test.ts`, with fake timers:
  - `"commits after delayMs, not before"`;
  - `"undo before the delay sends nothing and returns true; after, returns false"`;
  - `"holding the same key again replaces the pending request"`;
  - `"flushAll commits each pending send once with keepalive"`;
  - `"a second flushAll is a no-op"`;
  - `"onSent gets false when commit fails"`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/held.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/held.ts`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Write the failing e2e tests** in `e2e/lab.spec.ts`. Each test starts with `DELETE /api/lab`.
  - `"an instant pick saves at once and Undo writes the reversal"`: pick a tile, expect it pressed and `GET /api/lab` to hold `{ pick: id }`; click `Undo`, expect it unpressed and a second record `{ pick: null }`.
  - `"a failed instant action rolls back without Undo"`: tick Fail next and pick. The tile returns to unpressed, an error toast appears, and there's no `Undo` button.
  - `"a held wave is not sent until the toast goes"`: click Wave and see `Waving at Priya…`. `GET` is empty at 1 s and holds `{ wave: "priya" }` after 6 s.
  - `"Undo on a held wave sends nothing"`: click Wave, then `Undo`. After 6 s, `GET` is empty.
  - `"a held send still goes out when the page is hidden"`: click Wave, then run `dispatchEvent(new Event("pagehide"))` on the window. `GET` holds the wave within 1 s, and holds it exactly once after 6 s.
- [ ] **Step 6: Implement** `showUndoToast`, `lib/actions.ts`, the lab page, the lab API and the Playwright env change.
- [ ] **Step 7: Run** `npx playwright test lab.spec.ts`, which covers both projects. Expected: PASS.
- [ ] **Step 8: Commit** `feat(m3): instant actions with Undo and held sends`.

### Task B3: Sheet v2

**Files:**
- Create: `lib/sheet-drag.ts`
- Modify: `components/m3/sheet.tsx` and the `.m3-sheet` rules in `app/m3.css`
- Modify: `components/lab/lab-page.tsx`: the "Sheets you can drag" section (a "Suggest a snack" sheet with a Close button and tall scrolling content)
- Test: `tests/unit/sheet-drag.test.ts`, `e2e/lab.spec.ts`

**Interfaces:**
- Produces:
  - `sheetDragEnd(dy: number, velocity: number, height: number): "close" | "settle"`. `dy` is in px (down is positive) and `velocity` in px/ms. It returns `"close"` when `dy > 0.3 * height`, or when `velocity > 0.5 && dy > 24`; otherwise `"settle"`.
  - `Sheet` keeps its props: `{ open: boolean; onClose: () => void; label: string; children: ReactNode }`. Existing call sites don't change. New behaviour:
    - **Exit animation:** when `open` turns false, the sheet stays mounted with `data-state="closing"` until `animationend`, or 300 ms at most.
    - **Drag handle:** the drawn `::before` handle becomes a real `<button className="m3-sheet-handle" aria-label="Close">`. Pointer events on it move the panel with `translateY` (using `setPointerCapture`), and release calls `sheetDragEnd`. The handle is hidden, and dragging disabled, from 1100 px.
    - **Focus trap:** Tab and Shift+Tab cycle inside the panel.
    - Unchanged: `overscroll-behavior: contain` and the safe-area padding.

- [ ] **Step 1: Write the failing unit test**, `"sheetDragEnd"`:
  - `(100, 0.1, 400)` → settle;
  - `(130, 0.1, 400)` → close;
  - `(30, 0.8, 400)` → close;
  - `(20, 0.8, 400)` → settle.
- [ ] **Step 2: Run** `npx vitest run tests/unit/sheet-drag.test.ts`. Expected: FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Write the failing e2e tests:**
  - `"the sheet closes from the handle, not from scrolling"` (mobile only, `test.skip(!isMobile(page))`): open the sheet. Scroll its content with `mouse.wheel` and expect it still open. Then drag the handle 250 px down with `page.mouse` and expect the dialog gone.
  - `"the sheet's handle is a Close button and focus stays inside"` (both projects): open the sheet, then press Tab 15 times; `document.activeElement` stays inside `[role=dialog]`. On mobile, clicking the `Close` handle button closes it. On desktop, Escape closes it.
- [ ] **Step 6: Implement** the Sheet changes. **Step 7: Run** `npx playwright test lab.spec.ts` plus the specs that open sheets today: `feed.spec.ts`, `days.spec.ts` and `admin-app.spec.ts`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(m3): sheets you can drag, with an exit animation and focus trap`.

### Task B4: Rolling numbers, celebrations and live refresh

**Files:**
- Create: `lib/digits.ts` and `components/m3/rolling-number.tsx`
- Create: `lib/celebrate.ts` (pure guard) and `components/m3/celebrate.ts` (WAAPI)
- Create: `lib/live.ts`
- Modify: `components/lab/lab-page.tsx`: "Numbers that roll" (steps with Add 1,250 and Reset) and "Celebrate rare wins only" (an "All done for today" button)
- Test: `tests/unit/digits.test.ts`, `tests/unit/celebrate.test.ts`, `e2e/lab.spec.ts`

**Interfaces:**
- Produces:
  - `digitCells(value: number): { key: string; char: string; digit: number | null }[]`.
    - It formats with `Intl.NumberFormat("en-IN")`.
    - Keys count from the right (`"d0"` is the units column), so a column keeps its identity when the number gains digits. Separators get `digit: null` and the key `s<n>`.
  - `RollingNumber({ value, className }: { value: number; className?: string })`:
    - each digit column moves by `translateY(-digit * 1.15em)` over `var(--m3-dur) var(--m3-spring)`;
    - the real value sits in a visually hidden span, and the columns are `aria-hidden`.

    It's for steps, picks, votes and Wi-Fi speeds. Never use it for leave balances.
  - `celebrateOnce(key: string, today: string, storage: Pick<Storage, "getItem" | "setItem">): boolean` is true the first time per key per day. The storage key is `celebrated:<key>`.
  - `celebrate(at?: HTMLElement): void` throws 24 confetti pieces with `element.animate`, lasting 1.2 s, removed on finish. It does nothing when `matchMedia("(prefers-reduced-motion: reduce)").matches`.
  - `LIVE_MS = { presence: 30_000, tea: 60_000, adminQueue: 30_000 } as const` and `live(ms: number)`, which returns `{ refetchInterval: ms, refetchIntervalInBackground: false, refetchOnWindowFocus: true }`. TanStack already pauses polling when the page is hidden and refetches when it's visible again. Later batches spread `live(LIVE_MS.presence)` into their queries.

- [ ] **Step 1: Write the failing unit tests:**
  - `digitCells(10250)` gives chars `["1","0",",","2","5","0"]`, and the last cell's key is `"d0"`.
  - `digitCells(9)` and `digitCells(10)` share the `"d0"` key.
  - `digitCells(100000)` has chars `"1,00,000"`.
  - `celebrateOnce` is true, then false the same day, then true the next day.
- [ ] **Step 2: Run** `npx vitest run tests/unit/digits.test.ts tests/unit/celebrate.test.ts`. Expected: FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Write the failing e2e tests:**
  - `"numbers roll to the new value and read correctly"`: click Add 1,250 twice. The accessible text is `2,500 steps today` (via `getByText` on the hidden span).
  - `"celebration respects reduced motion"`: with `page.emulateMedia({ reducedMotion: "reduce" })`, clicking "All done for today" adds no `.m3-confetti` element. Without reduced motion, at least one is added and all are gone after 2 s.
- [ ] **Step 6: Implement** the components and lab sections. **Step 7: Run** `npx playwright test lab.spec.ts`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(m3): rolling numbers, rare celebrations, live refresh intervals`.

### Task B5: Page and in-page transitions

**Files:**
- Modify: `lib/nav.ts`: add `tabDirection(from: NavId | null, to: NavId): "nav-forward" | "nav-back" | null`.
- Modify: `components/m3/app-shell.tsx`:
  - top-bar and bottom-bar tab `Link`s get `transitionTypes={dir ? [dir] : undefined}`, from `tabDirection(active, item.id)`;
  - wrap `{children}` inside `<main className="m3-main">` in `<ViewTransition enter={{ "nav-forward": "m3-from-right", "nav-back": "m3-from-left", default: "none" }} exit={{ "nav-forward": "m3-to-left", "nav-back": "m3-to-right", default: "none" }} default="none">`.
- Create: `components/m3/crossfade.tsx`: `Crossfade({ k, children }: { k: string; children: ReactNode })`, which renders `<ViewTransition key={k} enter="m3-fade-in" exit="m3-fade-out" default="none">`. It's for URL-driven tabs; screens adopt it in their batches.
- Modify: `app/m3.css`: `::view-transition-old/new(.m3-from-right)` and the related keyframes. Slides use `var(--m3-dur-slow) var(--m3-spring)` and fades `200ms var(--m3-fade)`. Under reduced motion all of them become a 150 ms opacity fade.
- Test: `tests/unit/nav.test.ts` (create if missing), `e2e/navigation.spec.ts`

**Interfaces:**
- Consumes: `NavId` and the item order from `lib/nav.ts`: today, feed, days, snacks, browse.
- Produces: `tabDirection`, `Crossfade`, and the CSS classes `m3-from-right`, `m3-from-left`, `m3-to-left`, `m3-to-right`, `m3-fade-in` and `m3-fade-out`. The shared-element card → detail transitions are wired in the screen batches (Feed card → Event), using `<ViewTransition name share="m3-morph" default="none">` per the Next guide.

- [ ] **Step 1: Write the failing unit test**, `"tabDirection"`:
  - `("today","days")` → nav-forward;
  - `("snacks","feed")` → nav-back;
  - `("feed","feed")` → null;
  - `(null,"feed")` → null.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Write the failing e2e test** in `e2e/navigation.spec.ts`: `"tab changes still land when view transitions run or are missing"`.
  - Visit Today → Days → Feed by tab, expecting each heading and no console errors (the `consoleErrors` fixture).
  - Then repeat with `page.addInitScript(() => { delete (Document.prototype as any).startViewTransition; })`, which simulates older iOS Safari.
- [ ] **Step 6: Implement** the shell and CSS changes. **Step 7: Run** `npx playwright test navigation.spec.ts`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(m3): directional tab transitions and crossfade`.

### Task B6: Part B gate and PR

- [ ] **Step 1:** `npm run typecheck` (exit 0) and `npm test`.
- [ ] **Step 2:** `npx playwright test`, the full run. There's no `E2E_DATABASE_URL` run: Part B changes no SQL or store code.
- [ ] **Step 3:** Run the dev server with `INHOUSE_LAB=1` and look at `/lab` on a phone-sized viewport and on desktop, side by side with `Main.dc.html`, with reduced motion off and on. Note any mismatch in the PR.
- [ ] **Step 4:** Push `interaction-foundation` and open a PR titled "Interaction foundation". No attribution lines. **Each of push, PR and merge needs the owner's go-ahead.**
