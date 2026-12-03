# Teams and Automatic Birthday Cards from Zoho Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Feed "projects" with teams taken from Zoho departments, and show a designed birthday card on the day, with birthdays taken from Zoho and shown by default unless the person opts out.

**Architecture:** Everything is derived on read. Feed, Account and the admin panel call the existing cached `zohoDirectory()` and map each email to `{ team, birthday }`. The only new stored data is a per-employee `hideBirthday` flag. Nothing is added for posts, notifications or scheduled jobs.

**Tech Stack:** Next.js (repo version: read `node_modules/next/dist/docs/` before touching routes), TypeScript, TanStack Query, Vitest, Playwright, JSON store + Postgres store.

**Spec:** `docs/superpowers/specs/2026-12-03-zoho-teams-birthdays-design.md`
**Design board:** `docs/design/m3/M3TeamsBirthdays.dc.html` (preview: https://claude.ai/artifact/8WiCck2zCGhGqENfzR7rEw)

## Global Constraints

- Birthdays are day and month only (`"MM-DD"`). Never store, return or render a birth year or age, in any API response or screen, admin included.
- Team = Zoho `Department`. No fallback to the self-typed `WorkspaceProfile.department` or `project`.
- Zoho `not-connected` / `unavailable` → no teams anywhere and birthdays fall back to admin-entered dates; Feed, Account and the admin panel must still load.
- Birthday cards are shown only for app employees (rows in `store.listEmployees()`), never the viewer, never anyone with `leftOn` set, and never anyone with `hideBirthday: true`.
- Feb 29 birthdays show on Feb 28 in non-leap years.
- Dates are IST (`todayIST()` in `lib/time.ts`).
- Any Store change goes in both `lib/jsonstore.ts` and `lib/pgstore.ts` and is covered in `tests/store/contract.ts`.
- Client calls go through `lib/queries.ts` hooks with `fetchJSON` / `send` + `readError`. API bodies are parsed with `readJSON`.
- UI matches the board: card colours `#FFE08A` ground, `#3D2E00` ink, Lappy in a party hat, filled "Send a wish" button; "Wish sent" is flat text, not a button.
- Commit messages carry **no** `Co-Authored-By` or other Claude attribution line (owner instruction).
- While iterating, run only `npm run typecheck`, `npm test` and the affected spec. Run the full e2e suite once at the end (Task 7), plus `E2E_DATABASE_URL` because the store changes.

## Review Focus

1. A Zoho date of birth like `"14-Mar-1990"` or `"1990-03-14"` must become `"03-14"`. The year must never reach the response. (Task 1 test: `birthdayFromZoho` drops the year in every supported format.)
2. Zoho down while Feed loads: Feed renders without team chips, and admin-entered birthdays still show. (Task 4 test: `feedFor` with `zohoDirectory` mocked to `unavailable`.)
3. Someone who hid their birthday also has a Zoho date. The Zoho date must not override their choice. (Task 3 test: `celebrationsFor` excludes `hideBirthday` even with a Zoho birthday.)
4. Kudos sent to the birthday person earlier today: the card shows "Wish sent", not the button. (Task 4 test: `wished: true` when the viewer's kudos to that email is dated today IST.)
5. Anonymous note by someone in Engineering: it must not carry a team, which would de-anonymise it. (Task 4 test: anonymous notice → `team: null`.)

---

### Task 1: Read date of birth from Zoho

**Files:**
- Modify: `lib/zoho-people.ts` (`ZohoEmployeeProfile` ~line 40, profile parsing ~line 320-350)
- Test: `tests/unit/zoho-people.test.ts`

**Interfaces:**
- Produces: `ZohoEmployeeProfile.birthday: string | null` (`"MM-DD"`); exported pure `birthdayFromZoho(value: unknown, format: string): string | null`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/zoho-people.test.ts`:

```ts
describe("birthdayFromZoho", () => {
  it("keeps day and month only, in every supported format", () => {
    expect(birthdayFromZoho("14-Mar-1990", "dd-MMM-yyyy")).toBe("03-14");
    expect(birthdayFromZoho("1990-03-14", "yyyy-MM-dd")).toBe("03-14");
    expect(birthdayFromZoho("14/03/1990", "dd/MM/yyyy")).toBe("03-14");
  });
  it("is null when missing or invalid", () => {
    for (const v of [undefined, null, "", "-", "31-Feb-1990"]) expect(birthdayFromZoho(v, "dd-MMM-yyyy")).toBeNull();
  });
});
```

Also extend the existing directory test (the one that stubs `fetch`, ~line 87) so its record has `Date_of_birth: "14-Mar-1990"`, and assert that `profile.birthday === "03-14"` and that `JSON.stringify(profile)` does not contain `"1990"`.

- [ ] **Step 2: Run** `npx vitest run tests/unit/zoho-people.test.ts`. Expected: FAIL (`birthdayFromZoho` not exported).
- [ ] **Step 3: Implement** `birthdayFromZoho` using the existing `normalizeDate(value, format)`, then `.slice(5)`. In the profile parser, read `rec.Date_of_birth ?? rec.DateOfBirth ?? rec.Birth_Date ?? rec.Dateofbirth` into `birthday`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Also run `npm run typecheck` (exit 0).
- [ ] **Step 5: Commit** `git add lib/zoho-people.ts tests/unit/zoho-people.test.ts && git commit -m "Read date of birth (day and month only) from Zoho People"`

### Task 2: Store the birthday opt-out

**Files:**
- Modify: `lib/types.ts` (EmployeeRow ~line 24, Store interface ~line 300), `lib/jsonstore.ts` (`readEmployee` line 63, `setBirthday` ~266), `lib/pgstore.ts` (schema ~347, row map ~437, `setBirthday` ~806, migrations ~587-623)
- Modify (callers, to compile): `app/api/account/route.ts`, `app/api/people/route.ts`, `components/admin-app/person-panel.tsx`
- Test: `tests/store/contract.ts` (~line 650)

**Interfaces:**
- Produces: `EmployeeRow.hideBirthday: boolean` (stores always return it). `Store.setBirthday(email: string, birthday: string | null): Promise<boolean>` (the date only). `Store.setBirthdayHidden(email: string, hidden: boolean): Promise<boolean>`. `showBirthday` is removed from `EmployeeRow`.

- [ ] **Step 1: Write the failing contract test**, replacing the birthday block at ~line 650:

```ts
it("birthdays: date and opt-out are separate, and shown by default", async () => {
  expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: null, hideBirthday: false });
  expect(await store.setBirthday("a@innovinlabs.com", "03-14")).toBe(true);
  expect(await store.setBirthday("nobody@innovinlabs.com", "03-14")).toBe(false);
  expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: "03-14", hideBirthday: false });
  expect(await store.setBirthdayHidden("a@innovinlabs.com", true)).toBe(true);
  expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: "03-14", hideBirthday: true });
  expect(await store.setBirthdayHidden("nobody@innovinlabs.com", true)).toBe(false);
});
```

Add a migration test. JSON: write a legacy employee row `{ birthday: "05-01", showBirthday: false }` and one `{ birthday: "05-02", showBirthday: true }` into the JSON file, then read them back: `hideBirthday` is `true` and `false` respectively. Postgres: insert both rows with `show_birthday`, re-run the store's migrate, and expect the same, plus a third run that changes nothing. Gate the Postgres part on `TEST_DATABASE_URL`, as the file already does.

- [ ] **Step 2: Run** `npm test -- tests/store`. Expected: FAIL.
- [ ] **Step 3: Implement both stores.**
  - **JSON:** `readEmployee` sets `hideBirthday: e.hideBirthday ?? (!!e.birthday && e.showBirthday === false)` and drops `showBirthday`. Writes store `hideBirthday` explicitly. This covers the legacy rule with no flag needed.
  - **Postgres:** `ALTER TABLE employees ADD COLUMN IF NOT EXISTS hide_birthday boolean NOT NULL DEFAULT false`. Then, once, guarded by `settings` key `migrated:hide_birthday` in the same pattern as lines 587-623, run `UPDATE employees SET hide_birthday = true WHERE birthday IS NOT NULL AND show_birthday = false`. Keep the `show_birthday` column but stop reading it.
- [ ] **Step 4: Update callers.**
  - `PATCH /api/account`: the body becomes `{ hideBirthday: boolean }`, otherwise 400. It calls `setBirthdayHidden`.
  - `GET /api/account`: returns `hideBirthday` instead of `showBirthday`.
  - `/api/people` (admin): `birthday` sets the date via `setBirthday`. An optional `hideBirthday` boolean calls `setBirthdayHidden`.
  - `person-panel.tsx`: the switch reads `!person.hideBirthday` and sends `hideBirthday`.
- [ ] **Step 5: Run** `npm run typecheck` (exit 0), `npm test` (all pass), and `TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54329/innovin_test npm test -- tests/store` (pass; local Postgres setup is in `AGENTS.md`).
- [ ] **Step 6: Commit** `git commit -m "Store birthday opt-out separately; birthdays shown by default"`

### Task 3: Celebration and team rules

**Files:**
- Modify: `lib/member-features.ts` (`celebrationsFor`, `Celebration` ~57-80), `lib/feed-rules.ts` (`collectProjects` / `matchesProject` / `projectHighlights` ~61-104)
- Test: `tests/unit/member-features.test.ts` (create it if absent), `tests/unit/feed-rules.test.ts`

**Interfaces:**
- Consumes: `EmployeeRow.hideBirthday` (Task 2).
- Produces:
  - `type ZohoPerson = { team: string | null; birthday: string | null }`.
  - `celebrationsFor(employees: EmployeeRow[], today: string, zoho?: Map<string, ZohoPerson>, days = 7): Celebration[]`.
  - `Celebration` gains `team: string | null`.
  - In `feed-rules.ts`: `collectTeams(names)`, `matchesTeam(post: { team?: string | null }, selected)` and `teamHighlights(posts, canonicalNames)`, which return `{ team, latest, updates }[]`. They replace the `*Project*` functions, which are removed together with `normalizeProject` (rename it to `normalizeTeam`).

- [ ] **Step 1: Write the failing tests.**

```ts
const emp = (o: Partial<EmployeeRow>) => ({ email: "a@x.com", name: "Asha K", birthday: null, hideBirthday: false, leftOn: null, joinedOn: null, ...o }) as EmployeeRow;
it("Zoho birthday wins over the admin date and carries the team", () => {
  const c = celebrationsFor([emp({ birthday: "01-01" })], "2026-03-14", new Map([["a@x.com", { team: "Engineering", birthday: "03-14" }]]));
  expect(c).toMatchObject([{ type: "birthday", date: "2026-03-14", today: true, team: "Engineering", name: "Asha" }]);
});
it("admin date is the fallback when Zoho has none", () => {
  expect(celebrationsFor([emp({ birthday: "03-14" })], "2026-03-14")).toHaveLength(1);
});
it("never shows hidden or departed people", () => {
  const z = new Map([["a@x.com", { team: null, birthday: "03-14" }]]);
  expect(celebrationsFor([emp({ hideBirthday: true })], "2026-03-14", z)).toEqual([]);
  expect(celebrationsFor([emp({ leftOn: "2026-01-31" })], "2026-03-14", z)).toEqual([]);
});
it("Feb 29 shows on Feb 28 in non-leap years", () => {
  expect(celebrationsFor([emp({ birthday: "02-29" })], "2027-02-28")[0]).toMatchObject({ date: "2027-02-28", today: true });
  expect(celebrationsFor([emp({ birthday: "02-29" })], "2028-02-29")[0]).toMatchObject({ date: "2028-02-29", today: true });
});
```

In `feed-rules.test.ts`, rename the project tests to the team functions with the same assertions. Add: `teamHighlights` ignores posts whose `team` is null.

- [ ] **Step 2: Run** `npx vitest run tests/unit/member-features.test.ts tests/unit/feed-rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the signatures above. The effective birthday is `zoho.get(email)?.birthday ?? e.birthday`. Skip the person if `e.hideBirthday || e.leftOn`. Anniversaries stay as they are, but also skip `leftOn`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Run `npm run typecheck`; callers in `lib/feed.ts` and `feed-page.tsx` will fail to compile, and Tasks 4-5 fix them. Don't commit a broken typecheck: do Task 4 Step 3 before committing, or commit Tasks 3 and 4 together.
- [ ] **Step 5: Commit** (together with Task 4).

### Task 4: Feed server: teams, birthdays, wishes

**Files:**
- Modify: `lib/notices.ts` (`noticeBoard`), `lib/feed.ts` (`FeedPost`, `feedFor`), `app/api/notices/route.ts` (lines 33-40: stop validating and saving `project`)
- Test: `tests/unit/admin-fixes.test.ts` (lines 102-117), new `tests/unit/feed-teams.test.ts`

**Interfaces:**
- Consumes: `zohoDirectory()` and `ZohoEmployeeProfile.birthday` (Task 1). `celebrationsFor(…, zoho)` and `collectTeams` (Task 3).
- Produces:
  - `noticeBoard(email: string, teamOf: (authorEmail: string) => string | null = () => null)`, which adds `team: string | null` to each notice. It is null when `anonymous` or when there is no author.
  - `FeedPost` variants `quote | feedback | kudos | poll` swap `project` for `team: string | null`.
  - The `feedFor` result swaps `projects` / `myProject` for `teams: string[]`, which lists only teams with at least one post.
  - `celebrations` items gain `team` and `wished: boolean`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/feed-teams.test.ts`. Mock `@/lib/zoho-people` (`zohoDirectory`) and use the JSON store in a temp dir, following `tests/unit/wifi-api.test.ts`.
  - **Team mapping:** Zoho maps `a@x.com → Engineering`. A kudos by `a@x.com` gets `team: "Engineering"`. An anonymous note by `a@x.com` gets `team: null`. `teams` equals `["Engineering"]`.
  - **Zoho down:** `zohoDirectory` → `{ state: "unavailable", employees: new Map() }`. Then `teams` is `[]`, and an admin-entered birthday for today still appears in `celebrations`.
  - **Wished:** a viewer kudos to `b@x.com` created today (IST) makes `celebrations[0].wished === true`. A kudos from yesterday leaves it `false`.
  - **No year:** with a Zoho birthday from `"14-Mar-1990"`, `JSON.stringify(feed)` does not contain `"1990"`, and every celebration's keys are a subset of `id, type, email, name, date, today, team, wished, years`.
  - In `admin-fixes.test.ts`: replace the `feed.projects` assertions with `feed.teams`, and the "stores valid project tags" case with "ignores a project field". The POST still returns 200, and the stored notice has no team.
- [ ] **Step 2: Run** `npx vitest run tests/unit/feed-teams.test.ts tests/unit/admin-fixes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `feedFor` gets `zohoDirectory()` in its first `Promise.all`. It builds `Map<email, ZohoPerson>` from `dir.employees` (team = `department`) and passes `teamOf` to `noticeBoard`.
  - `wished`: `notices.some(n => n.kind === "kudos" && n.mine && n.toEmail === c.email && istDay(n.createdAt) === today)`. `noticeBoard` already passes `toEmail` and `mine` through. `istDay` = the IST calendar date of an ISO timestamp; reuse the helper in `lib/time.ts` if there is one, otherwise add `istDay(iso: string): string` there.
  - Remove `listWorkspaceProfiles` from `feedFor` if nothing else uses it.
- [ ] **Step 4: Run** the same command plus `npm test` and `npm run typecheck`. Expected: all PASS, apart from compile errors in `feed-page.tsx` / `composer.tsx` / `post-card.tsx`, which Task 5 fixes. Do Task 5 before committing if typecheck fails.
- [ ] **Step 5: Commit** (Tasks 3-4, and 5 if needed) `git commit -m "Feed: teams from Zoho departments, birthdays from Zoho with wish state"`

### Task 5: Feed UI: birthday card and Team highlights

**Files:**
- Create: `components/feed/birthday-card.tsx`
- Modify: `components/feed/feed-page.tsx` (lines ~102-240), `components/feed/post-card.tsx` (lines 14, 24, 119-135), `components/feed/composer.tsx` (project field ~58-112), `lib/queries.ts` (Feed type follows the server)
- Test: `e2e/feed.spec.ts`

**Interfaces:**
- Consumes: `celebrations[]` with `team` and `wished`, `FeedPost.team`, `teams` (Task 4).
- Produces: `BirthdayCard({ people, onWish }: { people: { email: string; name: string; team: string | null; wished: boolean }[]; onWish: (email: string) => void })`.

- [ ] **Step 1: Write the failing e2e test** in `e2e/feed.spec.ts`. Zoho isn't mocked in e2e, so use the admin fallback: an admin sets `b`'s birthday to today's `MM-DD` through `/api/people`, and `a` opens `/feed`.

```ts
test("a birthday today is pinned at the top all day, and a wish turns into Wish sent", async ({ page }) => {
  // arrange: admin sets B's birthday to today; A signs in
  const card = page.getByRole("region", { name: /birthday/i });
  await expect(card.getByRole("heading", { name: `Happy birthday, ${firstNameB}` })).toBeVisible();
  await page.reload();                                   // still there after the catch-up stack is cleared
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Send a wish" }).click();
  // composer opens as a kudos to B; send it
  await expect(card.getByText("Wish sent")).toBeVisible();
  await expect(card.getByRole("button", { name: "Send a wish" })).toHaveCount(0);
});
test("someone who hid their birthday gets no card", async ({ page }) => { /* B hides via PATCH /api/account { hideBirthday: true }; no birthday region */ });
```

- [ ] **Step 2: Run** `npx playwright test feed.spec.ts --project=desktop`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`BirthdayCard`:** build it to board frames 1 and 2. One person gets the large card: Lappy in a party hat, "Today · {d Month}", "Happy birthday, {name}", the team line (only when present) and a filled **Send a wish** button. Several people get the "N birthdays today" header and a compact row each. The `wished` state shows flat "Wish sent". `<section aria-label>` is "{name}'s birthday" or "{N} birthdays today".
  - **`feed-page.tsx`:** render the card above the stack whenever `celebrations.some(c => c.today && c.type === "birthday")`. Remove the birthday items from the frozen catch-up stack.
  - **Team highlights:** rename the section to "Team highlights", the chips to "All teams" + `teams`, and the URL param to `?team=`. Hide the whole section when `teams` is empty.
  - **`post-card.tsx`:** show `· {team}` where it showed the project. Remove the old `birthday` card type.
  - **`composer.tsx`:** remove the project field, its hint and its props.
- [ ] **Step 4: Run** `npm run typecheck`, `npm test`, and `npx playwright test feed.spec.ts --project=desktop`. Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "Feed: designed birthday card pinned all day; Team highlights replace projects"`

### Task 6: Account switch and admin panel

**Files:**
- Modify: `app/api/account/route.ts`, `components/account/account-page.tsx` (~line 64 comment and settings card), `lib/queries.ts` (account type and mutation), `components/admin-app/person-panel.tsx` (birthday block ~420-450)
- Test: `e2e/account.spec.ts`, `e2e/api.spec.ts` (account section)

**Interfaces:**
- Consumes: `setBirthdayHidden` (Task 2) and `zohoDirectory` (Task 1).
- Produces: `GET /api/account` returns `birthday: string | null` (`MM-DD`, Zoho first, then admin), `birthdaySource: "zoho" | "admin" | null` and `hideBirthday: boolean`.

- [ ] **Step 1: Write the failing tests.**
  - **api.spec:** `PATCH /api/account { hideBirthday: true }` returns 200, then GET shows `hideBirthday: true`. `{ hideBirthday: "yes" }` returns 400. GET never contains a 4-digit year next to the birthday.
  - **account.spec (first test):** with an admin-set birthday, Account shows the switch "Show my birthday on the Feed" as checked and the line "14 March". Turning it off persists after a reload.
  - **account.spec (second test):** with no birthday, the switch is disabled and the copy reads "Zoho People has no birthday for you. Ask HR to add it."
- [ ] **Step 2: Run** `npx playwright test account.spec.ts api.spec.ts --project=desktop --project=api -g "birthday"`. Expected: FAIL.
- [ ] **Step 3: Implement** to board frame 4. The date line reads "{d Month} · from Zoho People" when `birthdaySource === "zoho"`, and "{d Month}" otherwise. In the admin panel, when the person's `zohoProfile.birthday` exists, show it read-only instead of the day/month selects. The selects stay only for the fallback. The switch sends `hideBirthday`.
- [ ] **Step 4: Run** the same command plus `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Account and admin: show-my-birthday switch, Zoho date read-only"`

### Task 7: Full gate, docs, PR

**Files:**
- Modify: `AGENTS.md` (Conventions: one line that teams and birthdays come from Zoho and are derived on read), `docs/design/m3/README.md` and `canvas.json` (already changed in the working tree), the spec status line
- Add to the commit: the spec, the plan and `docs/design/m3/M3TeamsBirthdays.dc.html`

- [ ] **Step 1: Run** `npm run typecheck` (exit 0) and `npm test` (all pass).
- [ ] **Step 2: Run** `npx playwright test` (all projects, JSON store). Expected: 0 failed.
- [ ] **Step 3: Run** `E2E_DATABASE_URL=postgres://postgres@127.0.0.1:54329/innovin_e2e npx playwright test`. Expected: 0 failed.
- [ ] **Step 4: Commit** the docs `git commit -m "Docs: teams and birthday design, plan and board"`
- [ ] **Step 5:** Ask the owner before pushing and before opening a PR. `gh` must be signed in as the account with repo access; if `gh pr create` says "must be a collaborator", give the owner the compare link instead. Never merge.
