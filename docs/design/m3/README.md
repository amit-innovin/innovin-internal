# Material 3 prototype snapshot

The build reference for the Material 3 rebuild (branch `m3-foundation-home` and later stages).

- Canvas: https://claude.ai/artifact/NRpZBjTSvvoWB2yJNuTy7e (pages "Member app" and "Admin app"; created 19 Nov 2026 because the first canvas, DFhALZi4uN4Sxm7ng8CGN6, and the rationale page are no longer reachable)
- Snapshot taken: 19 Nov 2026. The canvas boards are published from these files; re-read the canvas before planning a stage.

| File | What it is |
|---|---|
| `Prototype.dc.html` | Phone prototype (390×844), one artboard with shared state |
| `DesktopPrototype.dc.html` | Desktop prototype (responsive page) |
| `M3MemberTabs.dc.html` | Member primary tabs aligned with Today (`Feed`, `Days`, `Snacks`, `Browse`, `Steps`) |
| `canvas.json` | Canvas index, including the rationale notes for each decision |

| Screen | Route | Stage |
|---|---|---|
| Home | `/` | 1 (foundation + Home) |
| Days | `/days` | 2 |
| Feed (+ important announcement sheet) | `/feed` | 3 |
| Tea & snacks | `/snacks` | 4 |
| Account, Notifications, Wi-Fi check, 10K steps | `/account`, `/notifications`, `/wifi`, `/steps` | 5 |
| Speak up | `/grievances` | 6 |
| Say hi (gestures and invites) | Home crowd cards, Notifications | 7 |
| Admin app (`M3AdminApp`, `M3AdminAppPhone`) | `/admin/*` | 8 |
| Event details, Help, Sign in (`M3EventDetails`, `M3Help`, `M3SignIn`); admin event Edit + Details | `/feed/events/[id]`, `/help`, `/sign-in`, `/admin/publish` | 9 |
| Today (`M3Today`, `M3TodayPhone`): no sidebar, top tabs, Apple Health-style summary; Browse; aligned web tabs (`M3MemberTabs`) | `/`, `/feed`, `/days`, `/snacks`, `/browse`, `/steps` | 10 |
| Teams and birthday cards from Zoho (`M3TeamsBirthdays`): birthday card, several birthdays, Team highlights, Account switch | `/feed`, `/account` | 11 |

The Reading list is out of the design for now: no navigation entry points.

Today and Browse (19 Nov 2026) replace Home and the sidebar. Their canvas is https://claude.ai/artifact/1cR9t8dgrFiqAPsFeV1kPo; the board files here are a snapshot of it. Sample data on the boards is illustrative.

## Interactive UX (Dec 2026)

Canvas: https://claude.ai/artifact/NczAwesUYCrkQ22Mt3aY46 (the Material 3 canvas above was not reachable from the
working account, so these boards live on their own canvas). Files: `interactive/`. Design doc:
`docs/superpowers/specs/2026-12-09-interactive-ux-design.md`.

**Start here (new to this work)**
1. Read the design doc above: intent, goals, the interaction language, telemetry, per-screen changes, owner decisions.
2. Read `interactive/OPEN-QUESTIONS.md`: 25 questions still open, each with what the board draws and a recommendation.
3. Read `interactive/BRIEF.md`: the rules every board follows (tokens, interaction language, desktop and admin rules,
   owner decisions). Use it when you draw or change a board.
4. Look at the boards. On the canvas (ask the owner to share it with you), the top rows are the phone boards, then
   "Member app on desktop" (all 18 screens at 1280 px), then the admin app. Every board is clickable and has a note
   under it: "every part of the current screen … New: …". Board controls (dashed boxes) show states you can't click to.
   Without canvas access, read the `.dc.html` files: the markup is the layout, and `renderVals()` holds the states,
   copy and behaviour. `canvas.json` is the layout and all the notes.
5. Building a screen: start from its phone and desktop boards and the design-doc row for its batch; don't invent states
   the boards don't draw.

There are 47 boards: 18 phone, 18 desktop, 10 admin, plus the interaction language.

| Board | File | Batch |
|---|---|---|
| Interaction language (instant + undo, held send, draggable sheets, rolling numbers, springs, live, card → page, celebrations) | `interactive/Main.dc.html` | foundation |
| Today | `interactive/TodayPhone.dc.html` | 1 |
| Feed | `interactive/FeedPhone.dc.html` | 1 |
| Feedback (new) | `interactive/FeedbackPhone.dc.html` | 1 |
| Days | `interactive/DaysPhone.dc.html` | 2 |
| Tea & snacks | `interactive/SnacksPhone.dc.html` | 2 |
| Browse | `interactive/BrowsePhone.dc.html` | 3 |
| 10K steps | `interactive/StepsPhone.dc.html` | 3 |
| People | `interactive/PeoplePhone.dc.html` | 3 |
| Notifications | `interactive/NotificationsPhone.dc.html` | 3 |
| Event | `interactive/EventPhone.dc.html` | 4 |
| Events (agenda) | `interactive/EventsPhone.dc.html` | 4 |
| Account | `interactive/AccountPhone.dc.html` | 4 |
| Office Wi-Fi | `interactive/WifiPhone.dc.html` | 4 |
| Help | `interactive/HelpPhone.dc.html` | 4 |
| Reimbursements | `interactive/ClaimsPhone.dc.html` | 5 |
| Devices | `interactive/DevicesPhone.dc.html` | 5 |
| Speak up | `interactive/SpeakUpPhone.dc.html` | 5 |
| Sign in | `interactive/SignInPhone.dc.html` | 5 |
| Today (desktop) | `interactive/TodayDesktop.dc.html` | 1 |
| Feed (desktop) | `interactive/FeedDesktop.dc.html` | — |
| Feedback (desktop) | `interactive/FeedbackDesktop.dc.html` | — |
| Events (desktop) | `interactive/EventsDesktop.dc.html` | — |
| Event (desktop) | `interactive/EventDesktop.dc.html` | — |
| Days (desktop) | `interactive/DaysDesktop.dc.html` | — |
| Tea & snacks (desktop) | `interactive/SnacksDesktop.dc.html` | — |
| Browse (desktop) | `interactive/BrowseDesktop.dc.html` | — |
| 10K steps (desktop) | `interactive/StepsDesktop.dc.html` | — |
| People (desktop) | `interactive/PeopleDesktop.dc.html` | — |
| Notifications (desktop) | `interactive/NotificationsDesktop.dc.html` | — |
| Account (desktop) | `interactive/AccountDesktop.dc.html` | — |
| Office Wi-Fi (desktop) | `interactive/WifiDesktop.dc.html` | — |
| Help (desktop) | `interactive/HelpDesktop.dc.html` | — |
| Reimbursements (desktop) | `interactive/ClaimsDesktop.dc.html` | — |
| Devices (desktop) | `interactive/DevicesDesktop.dc.html` | — |
| Speak up (desktop) | `interactive/SpeakUpDesktop.dc.html` | — |
| Sign in (desktop) | `interactive/SignInDesktop.dc.html` | — |
| Admin Today | `interactive/AdminToday.dc.html` | 6 |
| Review one by one | `interactive/AdminReview.dc.html` | 6 |
| Admin People | `interactive/AdminPeople.dc.html` | 6 |
| Admin Speak up (+ Feedback) | `interactive/AdminSpeakUp.dc.html` | 6 |
| Admin Claims | `interactive/AdminClaims.dc.html` | 6 |
| Admin Publish | `interactive/AdminPublish.dc.html` | 7 |
| Admin Office (+ snack shelf) | `interactive/AdminOffice.dc.html` | 7 |
| Admin Wi-Fi | `interactive/AdminWifi.dc.html` | 7 |
| Admin Devices | `interactive/AdminDevices.dc.html` | 7 |
| ⌘K and audit log | `interactive/AdminCommandK.dc.html` | 7 |

`interactive/BRIEF.md` is the shared brief the boards were drawn from (rules, tokens, owner decisions).
