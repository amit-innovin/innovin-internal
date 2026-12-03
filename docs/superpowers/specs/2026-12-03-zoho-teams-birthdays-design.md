# Teams and automatic birthday cards from Zoho People

Date: 2026-12-03 · Status: built on branch `zoho-teams-birthdays` (2026-12-03)

## Intent

Two changes, both driven by Zoho People so nobody has to maintain the data by hand:

1. **Teams instead of projects.** Feed's "project" grouping (PR #22) is replaced by **teams**. Innovin doesn't
   post project-related items, so a self-typed project name is the wrong unit. A person's team is their
   **Zoho department**.
2. **Automatic birthday cards.** On someone's birthday the app shows a designed birthday card, **without
   anyone doing anything**: the date comes from Zoho, and the card appears on the day.

## Goals

- Team = Zoho `Department`, read through the existing Zoho directory call. No typing, no duplicates.
- Feed "Project highlights" becomes **Team highlights**: posts group under the **author's team**
  automatically. The composer loses the project picker.
- Birthday = Zoho `Date_of_birth`. Only day and month are kept; the year and age are never stored or shown.
- On the day, Feed shows a designed birthday card with the person's first name and team, and a
  **Send a wish** button that opens a kudos to them. It stays visible all day (today it only shows in the
  catch-up stack and disappears once you've caught up). Today/Home shows it only if the canvas draws it.
- Birthdays **show by default**. A person can turn theirs off in Account. (Owner decision, 2026-12-03.)

## Non-goals

- No push notification for birthdays in this change (possible follow-up; would need a scheduled job).
- No team pages, team admin screens or team management in the app. Zoho is the only source.
- No change to work anniversaries beyond what already exists.

## Anti-goals (a failure even if it works)

- Showing anyone's birth **year** or age, anywhere, including admin screens and API responses.
- Showing a birthday for someone who turned it off.
- A birthday card appearing twice, or a day missed, because a job didn't run.
- Storing posts or notifications for birthdays (`AGENTS.md`: notifications and celebrations are derived).
- Teams typed by hand drifting from Zoho ("Dev" vs "Developers").

## Constraints

- Zoho directory data is loaded live with an in-memory cache (`lib/zoho-people.ts`, `loadDirectory`); it is
  not persisted. Zoho may also be **not configured** (local dev, tests, before the integration is live).
- Any Store change goes in both `lib/jsonstore.ts` and `lib/pgstore.ts`, covered in `tests/store/contract.ts`.
- The canvas is the source of truth: the birthday card and Team highlights are drawn on the canvas
  ("Member app" page) **before** code. Lappy may appear on the birthday card (celebrations are allowed).
- Client calls go through TanStack Query hooks in `lib/queries.ts`.

## Approaches

1. **Derived on read (chosen).** Feed and Today compute teams and today's birthdays from the Zoho
   directory each time they load (cached). Nothing new is stored except the opt-out flag. Can't double-post
   or miss a day; follows the "derive, don't store" rule. Trade-off: no push notification.
2. **Morning scheduled job that creates real posts.** Allows a push, but adds a scheduled job,
   idempotency and missed-run handling, and stores derived data against the repo's rules. Rejected.

The owner picked approach 1.

## Design

### Zoho data

- `ZohoEmployeeProfile` gains `birthday: string | null` as `MM-DD`, parsed from `Date_of_birth` /
  `DateOfBirth` / `Birth_Date` using the existing date-format handling. The year is dropped at parse time.
- `department` already exists and becomes the team.
- A small server helper (e.g. `zohoPeopleIndex()` in `lib/zoho-people.ts`) returns
  `Map<email, { team, birthday }>` from the cached directory, or an empty map when Zoho isn't configured
  or fails. Feed must never fail because Zoho is down.

### Teams in Feed

- `feedFor` resolves each author's team **server-side** from the raw notice rows (`authorEmail`), before
  `noticeBoard` strips emails (`lib/notices.ts:8-10`). Author emails are never sent to the client. A post's
  team is the author's team at read time (not saved on the post). Anonymous notes are stored with
  `authorEmail: null`, so they have no team; kudos and polls are never anonymous.
- Team chips list only teams that have posts. `myTeam` is dropped unless the canvas uses it.
- `projects` / `myProject` in the Feed response become `teams` / `myTeam`. `projectHighlights`,
  `collectProjects`, `matchesProject` are renamed and keyed by team. The URL filter becomes `?team=`.
- Composer: remove the project field and its hint. The existing `project` value on notices stays in the
  database but is no longer read or written (no destructive migration).
- The self-typed `project` on profiles (`/api/workspace`, `WorkspaceProfile.project`) is no longer used for
  grouping. `/api/notices` silently ignores a `project` field (column kept). Old `?project=` links are ignored.
- Zoho not configured or down → no team chips, no Team highlights section; no fallback to the self-typed
  `department`. The rest of Feed is unchanged.
- Code that changes: `app/api/notices/route.ts:33-40`, `lib/feed.ts` (`FeedPost.project`, `projects`,
  `myProject`), `lib/feed-rules.ts`, `feed-page.tsx`, `post-card.tsx`, `composer.tsx`, and tests
  `tests/unit/admin-fixes.test.ts:102-117`, `tests/unit/feed-rules.test.ts`, `tests/store/contract.ts:354,576-583`.

### Birthdays

- Effective birthday = Zoho birthday, else the admin-entered `birthday` (kept as a fallback).
- Visibility: the existing `showBirthday` boolean (default false in both stores) can't tell "never chose"
  from "chose no". Add `hideBirthday: boolean` (default false) to the Store in both backends. One-time
  migration: a row with a `birthday` set and `showBirthday === false` → `hideBirthday = true` (someone chose
  to hide it). Everyone else → shown. Run once: Postgres via the existing `settings 'migrated:*'` guard
  (`pgstore.ts:587-623`); JSON via an equivalent flag on load.
- Who gets a card: app employees only (people who have signed in at least once), not anyone who has left
  (`leftOn`, or Zoho exit date/status). Kudos needs an app employee to send a wish to.
- Feb 29 birthdays show on Feb 28 in non-leap years.
- `celebrationsFor` takes the effective birthday and `hideBirthday` instead of `showBirthday`.
- Account (new: there is no birthday control in Account today, only the API): one switch, "Show my
  birthday on the Feed", on by default. The date is shown read-only when it comes from Zoho. Drawn on the
  canvas first. `PATCH /api/account` changes to set only the switch (today it forces hidden when the date
  is null, `route.ts:31`).
- Admin person panel: shows the Zoho date read-only when there is one; admins can still enter a date only
  as a fallback when Zoho has none; same show/hide switch.
- The viewer never sees their own birthday card (unchanged).

### The birthday card

- A redesign of the existing birthday card (`post-card.tsx:119-121`, Lappy + Send a wish): celebration colours,
  illustration (Lappy allowed), "Happy birthday, Asha" with the team underneath, and one filled button
  **Send a wish** → opens the composer as a kudos to that person.
- It appears from 00:00 IST on the day and is gone the next day. Several birthdays on one day stack as
  separate cards.
- Exact look, placement on Today, and the several-birthdays state are drawn on the canvas first.

### Tests

- Unit: Zoho DOB parsing (formats, year dropped, missing), team index fallback, `celebrationsFor` with
  hide flag and Zoho-vs-admin precedence, team highlights grouping.
- Store contract: `hideBirthday` read/write and the migration rule, in both backends.
- E2E (Playwright has no Zoho mock): birthday card through the admin-entered fallback, shown all day,
  working Send a wish, hidden after opting out; Feed works with Zoho not configured. Teams are covered by
  unit tests only.

## Left to the builder

- Exact Zoho field-name fallbacks for date of birth, matched to the existing `normalizeDate` code. Verify
  against a real Zoho response: field-level permissions may hide `Date_of_birth` from the API user.
- Cache key and TTL reuse for the index (reuse the directory cache).
- Component structure for the card, within the canvas design.

## Owner decisions (2026-12-03)

- Teams come from Zoho departments; Feed projects are replaced by teams.
- Birthdays come from Zoho and appear automatically on the day, derived on read (no scheduled job).
- Birthdays show by default, with an opt-out in Account. Year and age are never shown.
- Cards only for people who have signed in to the app at least once (they can receive a wish).

## Still to do before building

- Draw on the canvas ("Member app"): the birthday card (one and several birthdays), the Account
  show-birthday switch, and Team highlights in Feed. Owner reviews the boards.
