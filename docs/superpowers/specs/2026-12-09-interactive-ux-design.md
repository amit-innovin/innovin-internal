# Interactive UX across every screen, with telemetry: design

Date: 2026-12-09 · Option A (foundation first) · Comparison page: https://claude.ai/artifact/UxrbxPWQ933mN4fQxNBxMA

## Intent

Home is the only screen that feels alive. Every other screen (member and admin) is "a page with some
functionality": header, stacked cards, buttons that grey out while saving, a toast. The owner wants colleagues to
**enjoy the app and come back more often**, not just finish tasks faster. Every page and feature is in scope; nothing
is to be skipped. We also need **telemetry** to know whether people actually come back.

What makes Home work, and what the rest should copy: you act in place (tea, RSVP, plan a day, steps, snack, wave),
data is live (the "Your day" needle), big numbers carry a tiny visual (ring, dot strip, bars), and it is personal and
time-aware.

## Goals

- Every screen lets you act in place, responds instantly, and offers Undo where a mistake is possible.
- One shared interaction language (motion, sheets, undo, transitions, live refresh) so all screens feel like one app.
- Surface data we already compute that gives people a reason to return: streaks, rank, anniversaries, upcoming
  birthdays, pace forecasts, live presence.
- Admins resolve work where they see it (review modes, in-place decisions) instead of hopping between pages.
- Telemetry that answers: is each feature used, do people come back weekly, do tasks complete, how fast do admins
  decide, how responsive is each page.

## Non-goals

- New features outside what each screen is for (e.g. no in-app leave application; leave stays in Zoho). Small new
  stored state that makes a screen actionable **is** in scope (owner decision): snooze/done on admin Needs-you items,
  Wi-Fi acknowledge/escalate, an audit log of role/exempt/left changes, a member's "ask admin to fix this day", and
  personal Wi-Fi history. Each is a Store change in both stores with contract tests.
- Offline mode, native app, native haptics on iOS (not possible on the web).
- Changing business rules (leave, claims, devices, office-day targets).

## Anti-goals (a failure even if it works)

- Novelty that slows down everyday actions. Check-in, leave, approvals stay fast and calm; the "wow" goes to rare
  moments (10K streak, birthday, first claim approved, all done for the day, passing someone in the league).
- Any telemetry that could identify a Speak up sender, or that carries claim amounts, bills, leave reasons or
  device photos.
- Vanity numbers. A number appears only if it drives an action; headcounts stay admin-only (AGENTS.md).
- Lappy outside the places the canvas draws him (no Lappy on attendance, leave, reminders).
- Screens that each invent their own sheet, motion or undo.

## Constraints

- **The canvas is the source of truth.** Every screen is drawn on the Material 3 canvas
  (https://claude.ai/artifact/NRpZBjTSvvoWB2yJNuTy7e; files in `docs/design/m3/`) and approved by the owner **before**
  it is built. The owner asked to see the UI/UX first, then the implementation.
- Existing stack: Next 16.4 / React 19.3 / TanStack Query / radix-ui / sonner / Tailwind 4 / `app/m3.css` tokens.
  New dependencies pinned exactly, published ≥ 7 days ago.
- Mostly used on phones as a home-screen web app (iOS Safari matters): no `navigator.vibrate` on iOS, no native
  pull-to-refresh in standalone mode, inputs ≥ 16px, safe-area insets, `dvh`.
- Store changes go in both `lib/jsonstore.ts` and `lib/pgstore.ts` with contract tests. Notifications stay derived;
  push never touches grievances.
- Claims are decided once (`updateClaim(id, from, …)`): no undo there; a confirm step instead.
- `prefers-reduced-motion` respected everywhere; INP p75 under 200 ms on mobile.

## Approaches considered

- **A. Foundation first, then screens in batches (chosen).** Build the shared interaction pieces and telemetry once,
  then draw → approve → build screens a few at a time. First visible change around week 3; consistent from the first
  redesigned screen; telemetry captures a baseline of the current app.
- B. Whole canvas first, then build everything. Shows the full vision early but ships nothing for ~2 months and boards
  drawn before the foundation exists may need redrawing.
- C. One screen at a time, end to end. Fastest visible wins but each screen reinvents sheets/motion/undo, recreating
  today's inconsistency, and needs a tidy-up pass.

The owner picked A after comparing all three on the comparison page.

## The design

### Phase 0: Quick fixes (separate small PR, can ship immediately)

- Help says Say hi is 3 a day; it is 10 (`lib/hi.ts` `HI_PER_DAY`); same wrong number in `components/home/say-hi.tsx`.
- Help says 8 office days as fixed; the target is computed (`lib/days.ts`).
- Home's Leave card links to `/days?tab=leave`, which Days ignores.
- Admin snack image picker never saves the picked image (`components/admin-app/office.tsx`).
- Stale comment in `lib/admin-queue.ts` contradicts the code.

### Phase 1: Foundation (drawn on the canvas as an "Interaction language" board first)

1. **Motion tokens** in `app/m3.css`: 3–4 spring easings as CSS `linear()` custom properties modelled on M3 Expressive
   spatial and effects springs (no bounce on opacity/colour). `@starting-style` entry animations for new rows, chips,
   toasts. Reduced-motion fallbacks to opacity only.
2. **Sheet v2** (`components/m3/sheet.tsx`): drag-to-dismiss by handle with velocity, exit animation, focus trap,
   `overscroll-behavior: contain`, safe-area padding. Every drag has a button alternative.
3. **Instant updates + Undo**: a mutation helper over TanStack Query (`onMutate` / rollback) plus one toast with an
   action button. Replace the admin snackbar that cannot hold an action, so there is one feedback system. Per-row
   pending state instead of one shared `isPending` that disables every row.
4. **Page and in-page transitions** with React `<ViewTransition>`: directional slide for tab/month changes, shared
   element for card → detail (feed card → event, list → person/device/claim), crossfade for URL-driven tabs.
   Browsers without View Transitions (older iOS Safari) just navigate instantly with no animation; nothing may
   depend on a transition having run.
5. **Animated numbers**: a small digit-roll component (no dependency) for counts that change in front of you
   (steps, picks, votes, Wi-Fi speeds). Never on leave balances.
6. **Live refresh**: short polling while visible for presence, tea, admin queues; refetch on `visibilitychange`.
7. **Celebration** primitive (small WAAPI confetti) for rare moments only.
8. **Telemetry** (see below), live from the end of week 2 so it measures the current app before screens change.

### Phase 2: Screens, in batches, each drawn → approved → built

Per-screen changes (from the full audit; every screen covered):

| Batch | Screen | Change |
|---|---|---|
| 1 | Today | New order: header with attendance, Pinned, In the office, Today's snack, Up next, From the team, Feedback / Speak up / Help. "Mark attendance" (office or remote) replaced Check in; attendance has no times and no check-out (owner, 11 Dec): the card says 'In the office today' / 'Remote today', Change switches office / remote with Undo, and 'Wrong day? Request a fix' (day, office / remote, reason; held send) goes to the admin queue. Pinned: office days, Wi-Fi, steps; no Zoho leave balances. In the office: one live row of faces with +N, tap for everyone and Wave. Today's snack: one line opening Tea & snacks. Up next: tea, announcement, poll, event, all-done celebration. |
| 1 | Feed | Order: header (+ Post), Celebrations strip (today's birthday first with confetti, then this week's birthdays and work anniversaries; wishes are held sends), New since yesterday (catch-up cards follow the finger and fling; ⋯ → Report → confirm; caught-up card says what's still waiting), Waiting on you (open polls and events, answered inline), All posts (kind chips plus a team picker over one list, new dots, Show N more, empty state). Important announcement sheet on open. The separate birthday card, Coming up, Team highlights and Earlier sections merge into Celebrations and All posts. Composer: Kudos, Poll, Quote; Feedback opens the Feedback board. |
| 2 | Days | Days: every part of the current screen (pace bar, calendar with all states, legend, usual days, coming up, leave, day sheet, mark today, celebration). No attendance times: a past day shows 'Marked as' Office / Remote and 'Recorded by' You / Fixed by admin, and why it counted (office counts toward the 8, remote doesn't). The fix form is 'It should be' office / remote plus a reason, sendable only when it differs from the record; the pending line can be withdrawn. |
| 2 | Tea & snacks | A food-delivery style menu sized for 50 items. Inline check-in (office or remote) instead of being sent Home. Tea in one row (4:00, answers by 3:30). Menu header: countdown to the order time (3:30 pm default, admin extension shown), ₹50 a head, anonymous. Sticky filter chips (Veg only, Under ₹30, Group deals, Bakery) and search. Sections (Popular today open; Savoury, Sweet, Bakery, Healthy, Drinks collapsed to one line with a preview, so 50 items start as about one screen; your pick's section opens; filters and search open what matches). Compact item rows (64 px, about 8 per screen): small photo, veg mark, name with ★ if popular (no numbers), price · note on one line (group deals: mini progress bar), PICK / JOIN button on the right. Floating Menu button jumps to a section. Bar above the nav like a cart: your pick, backup, countdown. Group deals: admin sets a minimum; 'x/6 joined'; JOIN opens a sheet with progress and backups; at order time the deal happens or you get your backup; outcome card after. Ideas at the end of the menu (votes, Add). New shelf fields: section, price, veg flag, note, optional minimum. Today's snack row opens this screen. |
| 3 | Feedback (new) | One board for "what should we fix or try", visible to everyone; replaces the Feed composer's Feedback type. Post as your name or Anonymous. Category (App, Office, Snacks, Other), held-send Post with Undo, Me too, tabs Open / Planned / Done, sort Most wanted / Newest, admin reply under the item. |
| 3 | Browse | Live tiles that say what's going on (who's in, latest invite, claim status, device to accept, last Wi-Fi speed, office days to plan); badges only for things to act on. Search across pages and settings by plain words ('bill' → Reimbursements). Live steps card with rolling count and +1,000. Feedback beside Speak up; Days & leave as a tile. Speak up shows a reply count only on the device that sent the message. |
| 3 | 10K steps | Ring with rolling count; streak and league rank chips; quick adds (+500 / +1,000 / +2,500) with Undo plus typing; tap a bar to pick the day (adds go to that day); passing someone says so, moves your row and celebrates; reaching 10K celebrates. League: This week / Today, steps to pass, Nudge as a held send, join / leave. |
| 3 | People | Search, Everyone / In office / Remote / On leave, grouped by team or A–Z, status dot on faces. Names, teams and today only (no check-in times, here or on Today). Profile sheet: usual days, birthday (or Hidden), years at Innovin from Zoho. Full Say hi (Wave, High five, Thanks!, Chai break?, Lunch together?, Walk?; invites take a time), 'x of 10 left today', note when someone has Say hi off; held send. Send kudos opens the Feed composer. |
| 3 | Notifications | Unread rows stay highlighted for a moment before being marked read; grouped Today / Yesterday / Earlier this week; filters All, Unread, For you, To do, Updates; act in place (invite I'm in / Not today, tea Yes / Skip, Say thanks for kudos, Wave back). Device rows open the device (accepting needs 4 condition photos). No swipe to dismiss: notifications are derived and have no table. |
| 4 | Event | Hero in the event's colour with a calendar-style date and live countdown; Add to calendar (events that didn't arrive as invites); place opens Maps; Copy link; Who's coming: tabs Going / Not going / No answer with counts and names, your answer moves you between them, 'Everyone can see your answer' under the buttons; instant I'm going / Not this time with Undo and a small celebration; 'Also tomorrow' with overlap notes; cancelled and passed states. |
| 4 | Events (new) | For many events at once: week strip with a dot per event, agenda grouped by day ('Tomorrow · 3 events · you're going to 1'), each card answerable in place (instant, Undo), overlap warning when you say yes to two clashing events, filters All / I'm going / category, Upcoming / Past, cancelled kept struck through. Opened from Feed ('All events'), Today ('2 more events tomorrow') and the Event page ('Also tomorrow'). |
| 4 | Account | Settings on the page instead of a hidden sheet: notifications on this phone (with blocked / unsupported guidance), Say hi, show birthday; spring switches with Undo, each describing both states; team and email from Zoho; usual-days chip opens Days; Help; Admin app for admins; Sign out. Your picture (owner ask, 10 Dec): take or choose a photo, one of 12 avatars, or initials on a colour; Remove photo. Photos get a move-and-zoom circle crop and are compressed on the phone: square crop, 512 × 512, WebP ~0.8 (JPEG where the browser can't encode WebP, e.g. Safari), typically 20–40 KB; re-encoding strips EXIF/location. Server checks type, dimensions, ≤ 200 KB; stored like claim files (Supabase Storage when configured, else the DB), served with a content-hash URL and long cache; shown wherever an avatar appears. |
| 4 | Wi-Fi | Gauge with live speed while testing (download, upload, delay); catch-the-packets kept; results count up; auto-report under 30 Mbps when marked in the office asks only for the area; 'Office Wi-Fi today' by area; every check and report is stored with the person's name (replaces today's identity-free reports and the device-only last check), so admins can follow up and history follows you across devices; report without testing. |
| 4 | Help | Answers rewritten for the redesign (Mark attendance, Request a fix, computed office days, no balances, tea 11:00 / 4:00, 3:30 order, group deals, Say hi 10 a day, Feedback vs Speak up, what inhouse measures); search and topics; Copy link per answer; a button to the screen each answer covers; real Install button where supported, three steps on iPhone; Still stuck → Feedback. |
| 5 | Claims | Totals (waiting, paid this month); filters; a status timeline per claim (Sent → Approved → Paid, or Not approved with the reason); camera-first New claim that checks the photo is sharp and under 2 MB before upload, then a big amount field, category and date chips; 90-day limit and duplicate hint shown while filling in; review step; Withdraw while waiting (no Undo needed). Amount is typed: no text recognition. |
| 5 | Devices | Builds on PR #54's 4 condition photos and history. 'You're holding …' summary; search by device or person; All / Available / With someone / Mine; over-a-day first; device sheet with where it is, actions, last condition photos to swipe, history timeline; photo slots with progress and a counting-down button; Accept with photos; Remove a personal device asks for a second tap and reminds you to wipe company data. |
| 5 | Speak up | Calm dark page; draft kept on the phone as you type; character counter; on-phone nudges when text could identify you (exact time, 'my desk', a colleague's name), nothing sent until Send; warmer sent moment with the reference; status bar per report; HR committee with 'talking to them isn't anonymous'. Works signed out. No telemetry on this route. |
| 5 | Sign in | Lappy; loading state after Continue with Google ('Opening Google…', no double tap), 'Still waiting? Try again' after 6 s; errors shake in; Speak up without signing in. Button stays a plain <a href>. |
| 6 | Admin Today | Admin Today: every part of the current screen (Needs you acted on in place: urgent Speak up, leave, attendance fix, claims, reported post, snack group deal (extend / Mark ordered), device overdue, announcement nudge, Feedback, Wi-Fi; Later snooze; all-clear; live Team today with filters, Nudge and Nudge all; Tea & snacks; held sends with Undo; remove-post confirm). Updated 11 Dec: the roster has no times ('Office · marked', 'Remote'); fix items read 'Not marked → Office' + reason, Decline needs a note; leave Reject has an optional reason; Mark in progress keeps the Speak up item (then Mark resolved); Wi-Fi offers Acknowledge and Mark fixed (held; reporters see it), no Escalate to IT. |
| 6 | Review modes: leaves, claims, Speak up | Review one by one: everything from the current Leaves, Claims and Speak up screens (leave type, dates, half day, reason, approve / reject, Zoho-pending read-only; claims with bill, files, dates, approve, reject with reason, mark paid with UTR, own-claim rule, 'someone already changed this'; Speak up urgent first, status, the note the sender sees, reported posts Keep / Remove). New: queue tabs with counts, queue list left, one big item, j / k / a / r / x / Esc / Enter, slide-out and next-in, 'waiting n d', leave context (balance after, who else is away), bulk leave approval, attendance fix requests (recorded vs asked, Zoho check, decline needs a note), duplicate hints, a '₹ to pay' total, a Feedback queue, held Undo, confirms, an all-clear with Lappy. |
| 6 | Admin Feedback and fixes | Feedback: set Open → Planned → Done with a one-line reply; author notified. Attendance fix requests in the Needs-you queue: approve (times change) or decline with a note. |
| 6 | Admin People | People: every part of the current screen (Attendance & directory / Leaves & balances; search and chips; month grid with sticky names, progress, dots, legend, month nav; person panel with Zoho details, live banner, calendar, Fix a day, check-in log, admin edits, Zoho attendance, balances and snapshot editor, leave history, joining date, usual days, steps offset, Exempt / Admin / Left with confirm, birthday; Leaves tab with pending, Zoho pending, balances, recent decisions). New: tap a grid cell to edit that day (office / remote / not in, time in 15-min steps); everything autosaves with Undo; j / k between people; Zoho mismatch dots with 'Use Zoho's'; pending fix requests as an orange ring; bulk leave approval; count tiles moved onto the chips. |
| 6 | Admin Speak up and Claims pages | Speak up: every part of the current screen (Open / Resolved / All in the URL, urgent first, topic, display name, day, status tag, body and image, Status they see, Note the sender sees, They see, reported posts rail with Keep / Remove, errors). New: inbox (list left, message right, rail), search, 'waiting 3 d', status changes held 5 s with Undo, note autosaves with suggested replies, a preview of what the sender sees, j / k / 1-2-3 / Esc, confirm before removing a post, and a Feedback tab (Open / Planned / Done, held status change, public reply sent only on Save, remove anonymous posts with confirm). Day only, no time or device. Claims: every part of the current screen (To review / To pay / Paid / Rejected / All with counts, month Export CSV, rows, review panel with bill and files, decided / paid lines, own-claim rule, Approve, Reject with reason, reference + Mark paid, empty and error states incl. 'Someone already changed this claim'). New: sortable table; totals (to approve, to pay, paid this month) that act as filters; a bill panel with zoom and a PDF state; 'Possible repeat' hints; confirm on every decision, no undo; select several to-pay and mark paid under one reference; per-person totals; j / k / a / r / x / Esc / Enter. |
| 7 | Publish | Publish: every part of the current screen (Announcements / Events tabs, title and message with counters, pin-until with past-date error, Published list with Seen by, delete confirm, loading / error / empty; Google Calendar card with connect, disconnect confirm and the five problems; event form with Google invite switch and errors; invite states sent / failed / stale / orphaned / cancel-not-reached with Send again; Edit, Cancel, Delete). New: live phone and desktop preview, an Important (pop-up) switch, pin chips, edit after posting, Seen / Not yet names with held re-nudge, Upcoming / Past, Duplicate, confirm before Cancel, Going / Not going / No answer with held nudge, Edit event in a side panel. |
| 7 | Office | Office: every part of the current screen (Closed days, Tea & snack times, Snack shelf tabs; add closed day with errors, upcoming list; the five times with checks; tea per round with Show names; today's order with pick bars, Mark ordered, Extend, Undo; Suggestions with Images / Add to shelf / Dismiss; shelf add, Images, Remove; image picker). /admin/snacks redirects to the shelf tab. New: month calendar with public holidays, Undo on removals, times that save themselves, Extend today's order (+15 / +30 / +60 or a time), a 50-item shelf manager with an item side panel (section, price, veg, note, minimum, photo), group-deal progress, Mark ordered settles deals and moves backups, Copy order for the vendor, ideas with votes. |
| 7 | Admin Wi-Fi | Wi-Fi: every part of the current screen (Today / week / hotspot counts, incident banner, reports with names, speeds, notes, multi-select, patterns grid with cell detail, live checks with names, follow-up panel, keys, board states). Updated 11 Dec: no IT team. New → Acknowledged → Fixed with filter chips; Acknowledge and Mark fixed are held sends the reporters see, per row, in bulk and on the incident; m marks fixed. |
| 7 | Admin Devices | Devices: every part of the current screen (Add device with name, model, serial, team, owner; list with holder, since, over a day, owner, not accepted, status tags; Manage: set owner, check in, OK / Damaged / Lost / Retired with note, history with photos; photo viewer; personal devices; empty and error states). New: side detail pane; inline edit with autosave; search and filters incl. Overdue and Needs attention; overdue first with Remind holder (held); Add form behind '+ Add device'; set owner as a held send with acceptance state and remind; Mark found / repaired; latest 4 photos with damage marks; swipeable photo history with filmstrip; j / k. |
| 7 | Everywhere (admin) | ⌘K and audit log (new). The palette opens over Admin Today: people, claims, devices, events, announcements, pages, settings and actions with highlighted matches and scope chips; Recent and Suggested when empty; ↑ ↓ ↵ Esc; actions that reach people are held sends. The audit log (from the palette or the avatar menu: Member app · Audit log · Sign out) lists who changed what by day with before → after: role, exempt, left, attendance fix, leave, claim, device owner; rows expand; filters by person, done-by, kind, date, search. |
| all | Consistency | One header style across member pages; URL state for every filter/tab/search; badges that match their queues. |

### Desktop layout for the member app

Every member screen also gets a desktop board, following the app's existing breakpoints: from 768 px a top bar with the five tabs (no bottom bar, no back arrows); from 1,100 px two columns at 7 : 5. Sheets become centred dialogs (or a side panel for long ones such as the snack menu and the event list), hover reveals secondary actions (Wave on a face), toasts sit bottom-left, and dialogs take Esc and Enter. Same content and order as the phone; nothing is desktop-only. All 18 member screens are drawn on desktop (master–detail for Feed, People, Notifications, Claims and Devices; a docked day panel on Days; a section rail and 'Your pick' cart on Snacks; a week calendar beside the Events agenda; topic rail on Help).

## Telemetry

- **Product events: a first-party `usage_events` table** (both stores + contract test; not `events`, which already
  holds Feed calendar events in `lib/pgstore.ts` / `lib/jsonstore.ts`), written via a small
  `track(name, props)` client helper that posts in batches (`sendBeacon` on hide) to one rate-limited route.
  Props are an allow-list per event name; no free text.
- **Identity (owner decision: totals only)**: events carry a pseudonymous id (keyed HMAC of the member id with a
  server secret), never the real id or email, so weekly return can be counted but no one's activity can be looked
  up. Anything under `/grievances` or Speak up sends nothing at all (not even a page view). No amounts, bills,
  reasons, photos.
- **Responsiveness**: Next's built-in `useReportWebVitals` sends INP/LCP per route into the same events pipeline
  (no new dependency, no plan dependency).
- **Speak up is dark on both sides**: no events from `/grievances`, the member Speak up screen, or the admin Speak up
  review (no time-to-decide, no undo counts). `track()` enforces a route/feature block list, not just a path check.
- **What we measure**: weekly active share per feature; return rate (members active in ≥ 3 of the last 5 workdays);
  task completion (claim started → submitted, device photos 4/4 → confirmed, snack picked → ordered); admin time to
  decide; error rate per mutation; Undo usage; INP p75 per route.
- **Where it's read**: an admin-only "Usage" view on the admin app showing feature- and company-level totals only,
  never a per-person view; numbers only where they drive a decision about the app. Retention: 180 days, then deleted.
  The project has no scheduled jobs, so pruning piggybacks on the ingest route: at most once a day per instance it
  deletes rows older than 180 days (an indexed delete; a no-op when nothing is old).
- Colleagues are told what is collected (a line in Help).

## Decided by the owner

- Option A, foundation first.
- See the UI/UX on the canvas before any implementation.
- Goal is enjoyment and repeat visits over raw task speed.
- Every page and feature is in scope; telemetry is required.
- New stored state that makes screens actionable is in scope (see Non-goals).
- Telemetry shows totals only, with pseudonymous ids; no per-person activity view.
- Today's "In the office" row shows a +N count to members, an exception to the admin-only headcount rule (10 Dec).
- Feedback posts can be named or anonymous (10 Dec).
- Events show who's going, who isn't and who hasn't answered, by name, to everyone (10 Dec). This replaces the Event page's 'no headcount for members' rule; the answer buttons say everyone can see it.
- Wi-Fi checks and reports are stored with names (10 Dec). Today's reports deliberately keep no identity (edit tokens); that design is replaced.
- Today, Feed, Days, Tea & snacks, batch 3 and batch 4 boards approved (10 Dec). Batch 5, desktop and admin boards drawn 10 Dec, awaiting review. Snacks follows a food-delivery menu (sections, compact rows, Menu jumper, pick bar), sized for 50 items.

## From the team call (10 Dec 2026)

- Today's snack took a whole phone screen: now one line opening a sheet.
- "In office" wasn't live, showed four people, gave no hint of more: one live row of faces with +N.
- Pinned was too far down: moved directly under the header.
- Don't show Zoho leave balances (SL/CL/EL); show only our own attendance.
- People couldn't find check-in/check-out, and an accidental check out broke someone's times: "Mark attendance"
  and "Request a fix" for members. (11 Dec: check-out and all attendance times were then removed entirely.)
- A Feedback place everyone can see. Owner, 10 Dec: posts can be named or anonymous.
- Snacks: ₹50 a head; pricier pack items happen only with enough picks (minimum quantity with a backup). No
  Instamart/Blinkit integration.
- Zoho's 3-day casual-leave stretch limit: noted; leave stays in Zoho, nothing to build.

- **Attendance has no times (11 Dec).** Marking attendance records only office or remote for the day: no check-in time,
  no check-out, nothing logged about when. Today, Days, Request a fix, admin Today, admin People, Fix a day and review mode
  show office / remote / not marked only. Request a fix asks for the day, office or remote, and a reason. This replaces the
  earlier "Check out with in/out times" design. (Office marking may still verify location once; it stores no time.)
- Answers to the 25 board questions (11 Dec), in `docs/design/m3/interactive/OPEN-QUESTIONS.md`: PDFs over 2 MB refused;
  Speak up desktop bar dark; sign-in tiles dropped; hover Wave kept; notification detail pane shows context; Wi-Fi report
  fields area / issue / note; Snacks pick panel drops the repeated lines; Feed desktop opens on the catch-up stack; Events
  calendar 4 weeks; only anonymous Feedback posts removable; claims can be approved in bulk; the Speak up note goes only on
  Save; the audit log also records Speak up status, Feed post removals, Office settings and device status; no IT team, so
  Wi-Fi reports go New → Acknowledged → Fixed and members see that status; Important switch on announcements; seen-by names
  shown to admins; "edited" shown, re-pop only if Important; public holidays from Zoho People; Mark ordered instant with
  Undo; time changes apply immediately; optional reason when rejecting leave; admin Fix a day instant with Undo; Speak up
  leaves the review queue only when Resolved.

Follow-ups (11 Dec, owner said "go ahead with your recommendations"):
- The public Feedback reply goes out only on Save (⌘ Enter too), as a held send with Undo, like the Speak up note.
- "Counts toward your office days" / "Doesn't count" sublines removed from Today and Days (explainer copy).
- Request a fix covers past days only; today is changed with "Change".

## Calls I made (owner can overturn)

- Feedback is its own board (public, with status and admin replies) and absorbs the Feed's Feedback post type,
  rather than staying a Feed post kind.
- Anonymous Feedback is stored with no author at all, the same rule as Speak up: no user id, no pseudonymous
  telemetry id on the post action, no push to the author (there is no link to send it through). "Yours" is marked only
  on the poster's device. Rate limiting for anonymous posts uses the same approach as Speak up. Admins can remove an
  abusive post (with confirm). Speak up stays the place for things only admins should read.
- Members see a group snack item's progress ("4 of 6") because it drives the pick; no names, ever.

- Phase 0 quick fixes as their own small PR.
- No new dependencies at all: no `motion`, `vaul` (unmaintained), `cmdk`, `posthog-js` or Speed Insights. Springs in
  CSS, sheet drag with pointer events, ⌘K on radix Dialog, web vitals via `useReportWebVitals`.
- **Undo has two modes in the shared helper.** Actions that reach someone else (wave, nudge, kudos, admin leave or
  Speak up status, post removal) hold the server write until the undo toast expires, and flush on page hide, so an
  undone action never pings anyone. The flush on `visibilitychange`/`pagehide` uses `navigator.sendBeacon` (or
  `fetch(…, { keepalive: true })`), so backgrounding the home-screen app on iOS doesn't drop a pending action. Actions that only affect you (snack pick, RSVP, plan a day, vote) write at once
  and write a reversal on Undo.
- Zoho vs app check-in mismatch flags show only when Zoho attendance data is returned; otherwise nothing is drawn.
- First-party events table instead of Vercel Web Analytics custom events (works on any plan, joins with our data,
  full control over privacy). No session replay.
- Batch order above (member before admin; Today/Feed first because they are opened most).
- 180-day event retention.
- No telemetry opt-out; a clear line in Help says what is collected (an opt-out would undercount return rate).
- Who a Wi-Fi escalation goes to: it marks the report "escalated" with a note for the admin's own follow-up with IT;
  it sends nothing outside the app.

## Left to the builder

- Exact spring values, durations and the digit-roll implementation.
- Polling intervals per query (within "live while visible").
- Event names and the per-event prop allow-lists.
- How each batch splits into PRs (one branch per change, per AGENTS.md).
