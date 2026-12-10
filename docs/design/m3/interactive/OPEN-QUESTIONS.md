# Open questions on the interactive UX boards

Raised while drawing batch 5, the desktop member boards and the admin boards (10 Dec 2026). None is decided
yet. Each has a recommendation; until the owner answers, build what the board draws and treat the
recommendation as the likely change. Record the answer here (and in the design doc's "Decided by the owner")
when it comes.

Boards: `docs/design/m3/interactive/` · Canvas: https://claude.ai/artifact/NczAwesUYCrkQ22Mt3aY46 ·
Design doc: `docs/superpowers/specs/2026-12-09-interactive-ux-design.md`

## Member screens

| # | Board | Question | Drawn as | Recommendation | Answer |
|---|---|---|---|---|---|
| 1 | ClaimsPhone / ClaimsDesktop | A PDF bill over 2 MB can't be shrunk on the device. Refuse it, or compress on the server? | Refused with a message | Refuse with a clear message | |
| 2 | SpeakUpDesktop | Signed in, the top bar is dark to match the page. Keep dark, or the standard white bar? | Dark | Keep dark | |
| 3 | SignInDesktop | Four illustration tiles (Tea rounds, Snacks, Your days, The team). Keep, or drop as explainer copy? | Shown | Drop them | |
| 4 | PeopleDesktop | Quick Wave on hover over a face, or only from the side panel? | Both | Keep hover Wave | |
| 5 | NotificationsDesktop | The detail pane shows extra context (who's on the tea list, a device's asset tag). OK? | Shown | Show it | |
| 6 | WifiPhone / WifiDesktop | Report form fields: area, what's happening, optional note. Right? | Those three | Yes | |
| 7 | SnacksDesktop | The "Your pick" panel repeats "₹50 a head" and adds "Who sees it: Nobody". Keep or drop? | Shown | Drop both (the header says them) | |
| 8 | FeedDesktop | Open the catch-up stack automatically in the right pane, or the newest post? | Catch-up stack | Catch-up stack | |
| 9 | EventsDesktop | Calendar range: this week and next only, or further? | 2 weeks | 4 weeks | |

## Admin screens

| # | Board | Question | Drawn as | Recommendation | Answer |
|---|---|---|---|---|---|
| 10 | AdminSpeakUp / AdminReview | Can admins remove named Feedback posts too, or only anonymous ones? | Anonymous only | Anonymous only | |
| 11 | AdminClaims | Approve several claims at once, or one at a time with the bill? | One at a time; bulk only for Mark paid | One at a time | |
| 12 | AdminSpeakUp | The note the sender sees autosaves ~1 s after typing stops. OK, or only on Save? | Autosave + Save | Only on Save (it reaches the sender) | |
| 13 | AdminCommandK | Audit log: also record Speak up status changes, Feed post removals, Office settings, device status? | Role, exempt, left, attendance fixes, leave, claims, device owner | Yes, add all of these | |
| 14 | AdminWifi | Escalate to IT: a person/email in the app, or a recorded note? | Recorded note | Recorded note | |
| 15 | AdminWifi / WifiPhone | Should members see "Acknowledged" / "With IT" on their own reports? | Admin board assumes yes; member board doesn't show it yet | Yes; add to the member Wi-Fi board | |
| 16 | AdminPublish | Add an Important (pop-up) switch, or keep "every announcement pops up once"? | Switch, on by default | Add the switch | |
| 17 | AdminPublish | Show names of who has / hasn't seen an announcement? (Code says counts only.) | Names | Names (in line with Events showing names) | |
| 18 | AdminPublish | Show "edited" to members? Should "Show it again" re-show it to people who saw it? | Edited shown; Show it again re-shows | Show "edited"; re-show only if Important | |
| 19 | AdminOffice | Public holidays on the closed-days calendar: Zoho, a fixed Kerala list, or entered by admins? | Fixed sample list | Fixed Kerala list that admins can edit | |
| 20 | AdminOffice | Mark ordered settles group deals: instant with Undo, or confirm? | Instant with Undo | Instant with Undo | |
| 21 | AdminOffice | Tea / snack time changes: from tomorrow, or immediately? | From tomorrow | Immediately (as the code does), with a note if today's round already passed | |
| 22 | AdminReview / AdminPeople | Rejecting leave: ask for a reason? (The API has no field today.) | No reason | Ask for a reason (new field) | |
| 23 | AdminPeople | Fix requests write the requested check-out time; Fix a day only sets check-in. Let admins edit check-out? | Check-out written only via requests | Yes, edit check-out too | |
| 24 | AdminPeople | Admin "Fix a day": instant with Undo, or a held send since the person sees it? | Instant with Undo | Instant with Undo | |
| 25 | AdminReview | A Speak up item leaves the queue after any status change, including In progress. Right? | Leaves on any change | Only when Resolved; In progress stays | |
