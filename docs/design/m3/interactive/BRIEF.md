# Brief for drawing design boards (inhouse internal app)

You are drawing interactive design boards for "inhouse", Innovin's internal staff app (Next.js; repo at
/Users/amitjaison/Documents/Innovin/innovin-internal). The boards are the source of truth the app is later built from.
The owner wants every screen "very useful and very interactive", things people enjoy coming back to, and has
explicitly asked that NOTHING on a screen be missed.

## Where things are
- Board folder: /private/tmp/claude-501/s/003053253516/scratchpad/wt-design/docs/design/m3/interactive/
- Write ONLY your own new files there (names given in your task). Do not edit any other file, do not edit
  canvas.json, do not publish anything, do not touch git. The coordinator does layout, publishing and commits.
- Study these examples before writing (format + quality bar):
  - TodayDesktop.dc.html: a member screen at desktop size (1280 × 860)
  - AdminToday.dc.html: an admin screen at desktop size
  - DaysPhone.dc.html, SnacksPhone.dc.html, PeoplePhone.dc.html: phone boards with sheets, undo, held sends
- Phone boards for every member screen are in the same folder (*Phone.dc.html). A desktop board must contain
  everything its phone board has (same sections, states, actions, copy), laid out for desktop.

## Board file format (.dc.html) — follow exactly
- Skeleton: `<!doctype html><html><head><meta charset="utf-8"><title>…</title><script src="./support.js"></script></head><body><x-dc><helmet>…fonts + <style>…</style></helmet> …markup… </x-dc><script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1280,"height":860}}'> class Component extends DCLogic { … renderVals() { return {…}; } } </script></body></html>`
- Markup uses `{{ name }}` holes only (no expressions in markup). Every hole must be a key returned by renderVals().
  Attribute values and style values can be holes. Event handlers: `onClick="{{ fn }}"`, `onInput="{{ fn }}"`, `onPointerDown` etc.
- Lists: `<sc-for list="{{ items }}" as="x" hint-placeholder-count="3">…{{ x.field }}…</sc-for>`.
  Conditionals: `<sc-if value="{{ flag }}" hint-placeholder-val="{{ true }}">…</sc-if>` (boolean holes).
- Logic: `this.state`, `this.setState(patch)`, timers in `this.t` cleared in componentWillUnmount. Handlers are closures
  created in renderVals over the current state `s`.
- Board root: a single div `width: 1280px; height: 860px; background: #F1F4FA; font-family: Figtree…; position: relative; overflow: hidden; display:flex; flex-direction:column`, with a scrolling `<main>`.
- Use only inline styles + the helmet <style>; emojis are fine as icon/photo stand-ins; no external images or libraries.
- "Board control" (a dashed box labelled "Board control (not in the app)") is how you show alternate states
  (error, empty, after a deadline, other permission states). Use it whenever a screen has states you can't reach by clicking.

## Testing (required before you finish)
From /private/tmp/claude-501/s/003053253516/scratchpad run:
`python3 runboard.py <BoardNameWithoutExt> "<js>"`
It extracts the board script (with a DCLogic stub), runs your js after `const c=new Component({}); c.t={}; let v=c.renderVals();`,
prints your console.log output, then checks every top-level `{{ hole }}` in the markup exists in renderVals and prints
`OK <Board>` (or the error / `MISSING HOLES: […]`). Call every handler you made at least once (re-read `v=c.renderVals()`
after each state change) and print key strings to prove the flows work. Fix everything until it prints OK.
Timers: clear them in your test (e.g. `clearTimeout(c.t.x)`) and set the resulting state directly if needed.

## Visual tokens
Figtree; primary #006493 (on-primary #fff); primary container #CAE6FF / #001E30; secondary container #D3E5F5 / #0C1D29;
ground #F1F4FA; cards #fff radius 20–22; text #181C20, muted #41474D; outline #C1C7CE / #71787E; success #2E7D4F
(container #CDEBD6 / #0B3D1F); warn #8A4A00 (container #FFDDB0 / #4A2800); error #BA1A1A (container #FFDAD6 / #410002);
tertiary/violet #65587B (container #EBDCFF / #20142F); pink #FFD9E2 / #5C1130. Buttons are pills; chips radius 8.

## Interaction language (apply everywhere)
- Actions that affect only you (pick, vote, RSVP, plan a day, settings) apply instantly with an Undo toast.
- Actions that reach other people (wave, nudge, kudos, invites, admin decisions on leave / Speak up status, reminders)
  are HELD sends: toast with Undo and a draining bar (5 s); nothing is sent until it expires.
- Irreversible decisions get a confirm instead of Undo: claim approve/reject/paid (decided once), removing a Feed post,
  marking someone as left.
- Springy motion (cubic-bezier(.3,1.4,.5,1)), items animate in/out, numbers can roll, live data pulses, rare celebrations.
- No vanity numbers for members (a number only when it drives an action). Members see names, teams and today's status
  only, never other people's check-in times. Admins may see headcounts and times.
- Lappy (the mascot) only on Today header, Sign in, celebrations, empty states.

## Desktop rules (member screens)
Follow the app's existing breakpoints: from 768 px a top bar (wordmark "inhouse", tabs Today · Feed · Days · Snacks ·
Browse, bell, avatar), no bottom bar, no back arrows; from 1,100 px content max-width ~1180 px, two columns at 7 : 5
where it helps. Bottom sheets become centred dialogs, or a right-hand side panel for long content (lists, menus,
details). Hover reveals secondary actions; toasts bottom-left; dialogs take Esc / Enter. Same content and order as the
phone board; nothing desktop-only, but use the width (grids, side-by-side panes, master–detail).
Name desktop boards `<Screen>Desktop.dc.html`. Pages reached from Browse keep the top bar with Browse highlighted.

## Admin rules
Desktop-first (1280 × 860). Shell exactly like AdminToday.dc.html: top bar with "inhouse", "Admin" pill, tabs
Today · People · Speak up · Publish · Office · Wi-Fi · Claims · Devices (badges where pending), "⌘K Jump to…", avatar.
Admins act in place, keyboard first where it helps (j/k next/prev, a approve, r reject, Esc), autosave instead of Save
buttons ("Saved ✓" inline), next/previous person, multi-select for bulk where safe. Read the current admin code for your
screens in components/admin-app/*.tsx and app/(admin)/admin/(m3)/** and inventory every section, action and state first.

## Owner decisions already made (do not reopen)
- Attendance has NO TIMES (owner, 11 Dec): "Mark attendance" records only office or remote for the day. No check-in time,
  no check-out, no "since 9:52", no durations, no in/out anywhere (member or admin). Members can "Request a fix" for a past
  day: the day, office or remote, and a reason → admin queue. Admin Fix a day sets office / remote / not marked only,
  instant with Undo. (Device "check in / take / return" is a different thing and stays.)
- No Zoho leave balances shown to members; leave is applied in Zoho. Admins still see balances.
- "In the office" shows faces with +N to members (exception to admin-only headcounts).
- Events: Going / Not going / No answer lists with names, visible to everyone. Events agenda screen exists.
- Wi-Fi checks and reports are stored WITH names; admins can follow up. There is no IT team: reports go New → Acknowledged →
  Fixed (no 'Escalate to IT'), and members see that status on their own reports.
- Feedback board: public, posts named or anonymous; status Open → Planned → Done with admin reply; Me too.
  Anonymous posts store no author. Speak up stays private/anonymous to admins.
- Snacks: food-delivery style menu (sections, compact rows, Menu jumper, pick bar), sized for 50 items; ₹50 a head;
  group deals: admin sets a minimum picks per shelf item; pickers choose a backup; at order time the deal happens or
  people get their backup. Shelf item fields: name, section (Savoury/Sweet/Bakery/Healthy/Drinks), price, veg flag,
  short note, optional minimum. Order time 3:30 pm by default; admin can extend today's. Tea rounds 11:00 (answers by
  10:45) and 4:00 (answers by 3:30). Snack picks anonymous; tea list is not.
- Say hi: Wave, High five, Thanks!, Chai break?, Lunch together?, Walk? (invites take a time); 10 a day; opt-in.
- Account: photo upload (crop, compressed on device to 512×512 WebP/JPEG ~20–40 KB, EXIF stripped), 12 avatars, or initials.
- Claims: 2 MB per file, within 90 days, ₹1,00,000 max; statuses submitted / approved / rejected / paid / withdrawn.
- Devices: 4 condition photos (Front, Back, Screen / sides, Extra) to take, return, accept or report.
- Telemetry: first-party totals only; nothing on Speak up.
- No new npm dependencies.

- 11 Dec answers (see OPEN-QUESTIONS.md): PDFs over 2 MB refused; Speak up desktop bar dark; sign-in tiles dropped; hover
  Wave kept; notification detail pane shows context; Snacks pick panel without the repeated ₹50 / 'Who sees it' lines; Feed
  desktop opens on the catch-up stack; Events calendar 4 weeks; admins remove only anonymous Feedback posts; claims can be
  approved in bulk (select several, one confirm); the Speak up note to the sender and the public Feedback reply go only on Save (no autosave); audit log
  also records Speak up status, Feed post removals, Office settings, device status; announcements get an Important switch
  (on by default; only Important ones pop up), admins see seen-by names, members see 'edited' and an edited Important one
  pops up again; public holidays come from Zoho People; Mark ordered instant with Undo; time changes apply immediately;
  rejecting leave has an optional reason; a Speak up item leaves the review queue only when Resolved.

## What to return (your final message)
For each board you wrote: the filename, a canvas note (≤ 150 words) in this shape: "<Screen>: every part of the
current screen (… list …). New: …", and any owner question you could not settle (be brief). Also list anything on the
current screen you deliberately left out and why. Keep the whole reply under 600 words.
