import { beforeEach, describe, expect, it } from "vitest";
import type { AttendanceRow, AwayRow, EmployeeRow, EventRow, FixRequestRow, GrievanceRow, StepsRow, Store, WifiCheckRow, WifiRow } from "@/lib/types";

// Behavioural contract every Store adapter must satisfy (JSON file + Postgres).
export function storeContract(name: string, getStore: () => Promise<Store>, resetData: () => Promise<void>) {
  describe(`${name} store contract`, () => {
    let store: Store;
    let seq = 0;
    const iso = (offsetMs = 0) => new Date(Date.UTC(2026, 8, 23, 4, 0, 0) + offsetMs).toISOString();
    const uid = () => `id-${Date.now()}-${++seq}`;

    beforeEach(async () => {
      store = await getStore();
      await resetData();
    });

    it("sets a picture, returns the one it replaced, and keeps it across sign-ins", async () => {
      await store.upsertEmployee(employee({ email: "pic@innovinlabs.com" }));
      expect((await store.getEmployee("pic@innovinlabs.com"))?.pic ?? null).toBeNull();
      expect(await store.setPicture("pic@innovinlabs.com", "a:🦊")).toEqual({ ok: true, previous: null });
      expect(await store.setPicture("pic@innovinlabs.com", "i:3")).toEqual({ ok: true, previous: "a:🦊" });
      await store.upsertEmployee(employee({ email: "pic@innovinlabs.com", name: "Renamed" }));
      expect((await store.getEmployee("pic@innovinlabs.com"))?.pic).toBe("i:3");
      expect((await store.listEmployees()).find((e) => e.email === "pic@innovinlabs.com")?.pic).toBe("i:3");
      expect(await store.setPicture("nobody@innovinlabs.com", "i:1")).toEqual({ ok: false, previous: null });
    });

    it("stores, reads and deletes a photo", async () => {
      const row = { id: "0b5a7c1e-1111-4222-8333-444455556666", email: "pic@innovinlabs.com", mime: "image/webp", size: 3, storage: "db" as const, key: "", createdAt: iso() };
      await store.addPhoto(row, "AAAA");
      expect(await store.getPhoto(row.id)).toEqual({ row, data: "AAAA" });
      expect(await store.deletePhoto(row.id)).toEqual(row);
      expect(await store.getPhoto(row.id)).toBeNull();
      expect(await store.deletePhoto(row.id)).toBeNull();
    });

    it("does not add RSVP to a cancelled or deleted event even through a stale caller",async()=>{
      const e=await store.addEvent({id:uid(),title:"Cancelled",body:"",category:"social",startsAt:iso(86400000),location:"",createdBy:"owner",createdAt:iso()});
      await store.updateEvent(e.id,e.createdAt,{...e,cancelledAt:iso(1000)},iso(1000));
      expect(await store.setRsvp(e.id,"late","late@innovinlabs.com",true)).toBe(false);
      expect(await store.listRsvps(e.id)).toEqual([]);
      await store.deleteEvent(e.id);
      expect(await store.setRsvp(e.id,"late",null,true)).toBe(false);
    });

    it("lets a creator correct an event without losing RSVPs and rejects stale edits/deletes", async () => {
      const event = await store.addEvent({id:uid(),title:"Original",body:"",category:"social",startsAt:iso(86400000),location:"Studio",createdBy:"creator@innovinlabs.com",createdAt:iso()});
      await store.setRsvp(event.id,"guest",null,true);
      const patch={title:"Corrected",body:"New details",category:"learning" as const,startsAt:iso(86400000),location:"Room 2"};
      expect(await store.updateEvent(event.id,event.createdAt,patch,iso(1000))).toMatchObject({...patch,createdBy:event.createdBy,updatedAt:iso(1000)});
      expect(await store.updateEvent(event.id,event.createdAt,patch,iso(2000))).toBeNull();
      expect(await store.rsvpCounts([event.id])).toEqual({[event.id]:1});
      expect(await store.deleteEvent(event.id,event.createdAt)).toBe(false);
      expect(await store.deleteEvent(event.id,iso(1000))).toBe(true);
    });

    it("moves a person's feed watermark forward only", async () => {
      await store.upsertEmployee(employee({ email: "a@innovinlabs.com" }));
      expect((await store.getEmployee("a@innovinlabs.com"))?.feedSeenAt ?? null).toBeNull();
      await store.setFeedSeenAt("a@innovinlabs.com", iso(60_000));
      await store.setFeedSeenAt("a@innovinlabs.com", iso());
      expect((await store.getEmployee("a@innovinlabs.com"))?.feedSeenAt).toBe(iso(60_000));
      await store.setFeedSeenAt("a@innovinlabs.com", iso(120_000));
      expect((await store.getEmployee("a@innovinlabs.com"))?.feedSeenAt).toBe(iso(120_000));
    });

    it("keeps important announcements and counts each person's acknowledgement once", async () => {
      await store.addAnnouncement({ id: "plain", title: "Parking", body: "", tag: "general", createdAt: iso() });
      await store.addAnnouncement({ id: "imp", title: "Office closed", body: "Maintenance", tag: "general", createdAt: iso(1000), important: true, authorName: "Anita", pinnedUntil: "2026-11-27" });
      const [imp, plain] = await store.listAnnouncements(10);
      expect(imp).toMatchObject({ id: "imp", important: true, authorName: "Anita", pinnedUntil: "2026-11-27" });
      expect(plain).toMatchObject({ id: "plain", important: false, authorName: null, pinnedUntil: null });
      await store.ackAnnouncement("imp", "a@innovinlabs.com");
      await store.ackAnnouncement("imp", "a@innovinlabs.com");
      await store.ackAnnouncement("imp", "b@innovinlabs.com");
      expect(await store.listAckedAnnouncementIds("a@innovinlabs.com")).toEqual(["imp"]);
      expect(await store.listAckedAnnouncementIds("c@innovinlabs.com")).toEqual([]);
      expect(await store.countAnnouncementAcks(["imp", "plain"])).toEqual({ imp: 2, plain: 0 });
      // Someone marked as left no longer counts as a reader.
      await store.upsertEmployee(employee({ email: "b@innovinlabs.com" }));
      await store.setLeftOn("b@innovinlabs.com", "2026-11-18");
      expect(await store.countAnnouncementAcks(["imp"])).toEqual({ imp: 1 });
    });

    it("lists who read an announcement, and an edit can make it pop up again", async () => {
      await store.addAnnouncement({ id: "ed", title: "Old", body: "Old body", tag: "Office", createdAt: iso(), important: true });
      await store.ackAnnouncement("ed", "a@innovinlabs.com");
      await store.ackAnnouncement("ed", "b@innovinlabs.com");
      await store.upsertEmployee(employee({ email: "b@innovinlabs.com" }));
      await store.setLeftOn("b@innovinlabs.com", "2026-11-18");
      expect(await store.listAnnouncementAcks(["ed", "none"])).toEqual([{ id: "ed", email: "a@innovinlabs.com" }]);
      expect(await store.listAnnouncementAcks([])).toEqual([]);
      // A quiet edit keeps who read it.
      expect(await store.editAnnouncement("ed", { title: "New", body: "New body", editedAt: iso(5000) }, false)).toMatchObject({ id: "ed", title: "New", body: "New body", editedAt: iso(5000), important: true });
      expect(await store.listAckedAnnouncementIds("a@innovinlabs.com")).toEqual(["ed"]);
      // resetAcks: everyone sees it again.
      await store.editAnnouncement("ed", { title: "Newer", body: "Newer body", editedAt: iso(6000) }, true);
      expect(await store.listAckedAnnouncementIds("a@innovinlabs.com")).toEqual([]);
      expect((await store.getAnnouncement("ed"))?.title).toBe("Newer");
      expect(await store.editAnnouncement("gone", { title: "x", body: "y", editedAt: iso() }, true)).toBeNull();
    });

    it("records a Publish nudge once per item per day", async () => {
      const row = { kind: "announcement" as const, itemId: "a1", date: "2026-12-30", by: "admin@innovinlabs.com", at: "2026-12-30T05:00:00.000Z" };
      expect(await store.addPublishNudge(row)).toBe(true);
      expect(await store.addPublishNudge({ ...row, at: "2026-12-30T06:00:00.000Z" })).toBe(false);
      expect(await store.addPublishNudge({ ...row, kind: "event" })).toBe(true);
      expect(await store.addPublishNudge({ ...row, date: "2026-12-31", at: "2026-12-31T05:00:00.000Z" })).toBe(true);
      expect((await store.listPublishNudges("2026-12-31")).map((n) => [n.kind, n.itemId, n.date])).toEqual([["announcement", "a1", "2026-12-31"]]);
      expect(await store.listPublishNudges("2026-12-30")).toHaveLength(3);
      expect((await store.listPublishNudges("2026-12-30"))[0]).toEqual(row);
    });

    it("keeps the audit log append-only, newest first, from a date", async () => {
      const row = (id: string, at: string, about: string | null = null) => ({ id, at, by: "admin@innovinlabs.com", kind: "leave" as const, about, what: "approved Sana N.’s casual leave for Thu 31 Dec", from: "Pending", to: "Approved", note: "Family function", link: "/admin/people?tab=leaves" });
      await store.addAudit(row("a1", "2026-12-30T05:00:00.000Z", "sana@innovinlabs.com"));
      await store.addAudit(row("a2", "2026-12-31T05:00:00.000Z"));
      await store.addAudit(row("a3", "2026-12-31T06:00:00.000Z"));
      expect((await store.listAudit("2026-12-31T00:00:00.000Z", 10)).map((r) => r.id)).toEqual(["a3", "a2"]);
      expect((await store.listAudit("2026-01-01T00:00:00.000Z", 2)).map((r) => r.id)).toEqual(["a3", "a2"]);
      expect((await store.listAudit("2026-01-01T00:00:00.000Z", 10)).at(-1)).toEqual(row("a1", "2026-12-30T05:00:00.000Z", "sana@innovinlabs.com"));
    });

    it("keeps one tea answer per person, round and day, including a skip", async () => {
      await store.setTeaAnswer("2026-11-18", "am", "a@innovinlabs.com", true);
      await store.setTeaAnswer("2026-11-18", "pm", "a@innovinlabs.com", false);
      await store.setTeaAnswer("2026-11-18", "am", "b@innovinlabs.com", true);
      await store.setTeaAnswer("2026-11-18", "am", "b@innovinlabs.com", null);
      const rows = (await store.listTeaAnswers("2026-11-18")).map(({ round, email, going }) => ({ round, email, going }));
      expect(rows.sort((x, y) => x.round.localeCompare(y.round))).toEqual([
        { round: "am", email: "a@innovinlabs.com", going: true },
        { round: "pm", email: "a@innovinlabs.com", going: false },
      ]);
    });

    it("reads tea from before rounds as an afternoon yes", async () => {
      await store.setTea("2026-11-17", "c@innovinlabs.com", true);
      expect((await store.listTeaAnswers("2026-11-17")).map(({ round, email, going }) => ({ round, email, going }))).toEqual([{ round: "pm", email: "c@innovinlabs.com", going: true }]);
      expect((await store.listTea("2026-11-17")).map((t) => t.email)).toEqual(["c@innovinlabs.com"]);
    });

    it("keeps one snack pick per person per day, and switching replaces it", async () => {
      await store.setSnackPick("2026-11-18", "ref-a", "samosa");
      await store.setSnackPick("2026-11-18", "ref-a", "fruit");
      await store.setSnackPick("2026-11-18", "ref-b", "fruit");
      await store.setSnackPick("2026-11-19", "ref-a", "samosa");
      expect((await store.listSnackPicks("2026-11-18")).sort((x, y) => x.voterRef.localeCompare(y.voterRef))).toEqual([{ itemId: "fruit", voterRef: "ref-a", backupId: null }, { itemId: "fruit", voterRef: "ref-b", backupId: null }]);
      await store.setSnackPick("2026-11-18", "ref-a", null);
      expect(await store.listSnackPicks("2026-11-18")).toEqual([{ itemId: "fruit", voterRef: "ref-b", backupId: null }]);
      // A group-deal pick keeps its backup; switching to a plain pick clears it.
      await store.setSnackPick("2026-11-18", "ref-b", "coffee", "fruit");
      expect(await store.listSnackPicks("2026-11-18")).toEqual([{ itemId: "coffee", voterRef: "ref-b", backupId: "fruit" }]);
      await store.setSnackPick("2026-11-18", "ref-b", "samosa");
      expect(await store.listSnackPicks("2026-11-18")).toEqual([{ itemId: "samosa", voterRef: "ref-b", backupId: null }]);
    });

    it("records a snack order once and restores the original timestamps on undo", async () => {
      const date = "2026-11-18";
      const previous = "2026-11-17T08:00:00.000Z";
      const at = `${date}T08:00:00.000Z`;
      await store.addSnack({ id: "samosa", name: "Samosa", note: "", status: "shelf", orderedAt: previous, createdAt: previous });
      await store.addSnack({ id: "fruit", name: "Fruit", note: "", status: "shelf", orderedAt: null, createdAt: previous });
      await store.setSnackPick(date, "ref-a", "samosa");
      await store.setSnackPick(date, "ref-b", "fruit");
      await store.setSnackOrder(date, at);
      await Promise.all([store.setSnackOrder(date, `${date}T09:00:00.000Z`), store.setSnackOrder(date, `${date}T10:00:00.000Z`)]);
      expect((await store.getSnack("samosa"))?.orderedAt).toBe(at);
      await store.setSnackOrder(date, null);
      await store.setSnackOrder(date, null);
      expect((await store.getSnack("samosa"))?.orderedAt).toBe(previous);
      expect((await store.getSnack("fruit"))?.orderedAt).toBeNull();
    });

    it("stores settings by key", async () => {
      expect(await store.getSetting("snackTea")).toBeNull();
      await store.setSetting("snackTea", { orderAt: "12:30" });
      await store.setSetting("snackTea", { orderAt: "13:00" });
      expect(await store.getSetting("snackTea")).toEqual({ orderAt: "13:00" });
    });

    it("keeps the step league opt-in and a nudge once a day per direction", async () => {
      await store.upsertEmployee(employee({ email: "a@innovinlabs.com" }));
      expect((await store.getEmployee("a@innovinlabs.com"))?.stepsLeague).toBe(false);
      expect(await store.setStepsLeague("a@innovinlabs.com", true)).toBe(true);
      expect((await store.getEmployee("a@innovinlabs.com"))?.stepsLeague).toBe(true);
      expect(await store.setStepsLeague("nobody@innovinlabs.com", true)).toBe(false);
      expect(await store.addNudge("2026-11-18", "a@innovinlabs.com", "b@innovinlabs.com")).toBe(true);
      expect(await store.addNudge("2026-11-18", "a@innovinlabs.com", "b@innovinlabs.com")).toBe(false);
      expect(await store.addNudge("2026-11-18", "b@innovinlabs.com", "a@innovinlabs.com")).toBe(true);
      expect(await store.addNudge("2026-11-19", "a@innovinlabs.com", "b@innovinlabs.com")).toBe(true);
      expect(await store.listNudgesFrom("2026-11-18", "a@innovinlabs.com")).toEqual(["b@innovinlabs.com"]);
      expect(await store.listNudgesFrom("2026-11-18", "c@innovinlabs.com")).toEqual([]);
    });

    it("keeps an admin's snoozes per card until they expire, and Undo clears one", async () => {
      const now = "2026-12-30T05:00:00.000Z";
      const later = "2026-12-31T03:30:00.000Z";
      await store.setSnooze({ email: "admin@innovinlabs.com", itemId: "leave:1", until: later }, now);
      await store.setSnooze({ email: "admin@innovinlabs.com", itemId: "claims", until: later }, now);
      await store.setSnooze({ email: "other@innovinlabs.com", itemId: "leave:1", until: later }, now);
      // Snoozing the same card again moves its time instead of adding a second row.
      await store.setSnooze({ email: "admin@innovinlabs.com", itemId: "claims", until: "2027-01-01T03:30:00.000Z" }, now);
      expect(await store.listSnoozes("admin@innovinlabs.com", now)).toEqual([
        { email: "admin@innovinlabs.com", itemId: "claims", until: "2027-01-01T03:30:00.000Z" },
        { email: "admin@innovinlabs.com", itemId: "leave:1", until: later },
      ]);
      // Expired ones don't list, and each admin sees only their own.
      expect((await store.listSnoozes("admin@innovinlabs.com", "2026-12-31T04:00:00.000Z")).map((z) => z.itemId)).toEqual(["claims"]);
      await store.clearSnooze("admin@innovinlabs.com", "claims");
      expect((await store.listSnoozes("admin@innovinlabs.com", now)).map((z) => z.itemId)).toEqual(["leave:1"]);
      expect((await store.listSnoozes("other@innovinlabs.com", now)).map((z) => z.itemId)).toEqual(["leave:1"]);
    });

    it("records admin check-in nudges once per person per day", async () => {
      const t1 = iso();
      const t2 = iso(60_000);
      const first = await store.addCheckinNudges([
        { date: "2026-12-03", email: "b@innovinlabs.com", by: "admin@innovinlabs.com", at: t1 },
        { date: "2026-12-03", email: "a@innovinlabs.com", by: "admin@innovinlabs.com", at: t1 },
      ]);
      expect(first).toHaveLength(2);
      const retry = await store.addCheckinNudges([
        { date: "2026-12-03", email: "a@innovinlabs.com", by: "admin@innovinlabs.com", at: t2 },
        { date: "2026-12-03", email: "c@innovinlabs.com", by: "admin@innovinlabs.com", at: t2 },
      ]);
      expect(retry).toEqual([{ date: "2026-12-03", email: "c@innovinlabs.com", by: "admin@innovinlabs.com", at: t2 }]);
      expect((await store.listCheckinNudges("2026-12-03")).map((r) => r.email)).toEqual([
        "a@innovinlabs.com",
        "b@innovinlabs.com",
        "c@innovinlabs.com",
      ]);
      expect(await store.addCheckinNudges([{ date: "2026-12-04", email: "a@innovinlabs.com", by: "admin@innovinlabs.com", at: t2 }])).toHaveLength(1);
    });

    it("adds steps to today's total in one step, capped, and decides the 10K", async () => {
      expect(await store.addSteps("a@innovinlabs.com", "2026-11-18", 6000)).toEqual({ steps: 6000, hit: false });
      const [x, y] = await Promise.all([store.addSteps("a@innovinlabs.com", "2026-11-18", 3000), store.addSteps("a@innovinlabs.com", "2026-11-18", 4000)]);
      expect(Math.max(x.steps, y.steps)).toBe(13000);
      const row = (await store.listSteps()).find((r) => r.email === "a@innovinlabs.com" && r.date === "2026-11-18");
      expect(row).toMatchObject({ steps: 13000, hit: true });
      expect(await store.addSteps("a@innovinlabs.com", "2026-11-18", 199_999)).toEqual({ steps: 200_000, hit: true });
    });

    it("keeps a 10K marked with the toggle when the step counter adds a few steps", async () => {
      await store.setSteps({ id: uid(), email: "t@innovinlabs.com", date: "2026-11-18", hit: true, steps: null, createdAt: iso() });
      expect(await store.addSteps("t@innovinlabs.com", "2026-11-18", 500)).toEqual({ steps: 500, hit: true });
      const row = (await store.listSteps()).find((r) => r.email === "t@innovinlabs.com" && r.date === "2026-11-18");
      expect(row).toMatchObject({ steps: 500, hit: true });
    });

    it("keeps where a Wi-Fi report came from", async () => {
      await store.addWifi({ id: uid(), quality: "poor", note: "", downMbps: 3, upMbps: 1, createdAt: iso(), area: "Pantry" });
      expect((await store.listWifi(5))[0]).toMatchObject({ quality: "poor", area: "Pantry" });
    });

    it("keeps a Speak up message's topic and an admin's reply", async () => {
      const g = await store.addGrievance({ id: uid(), body: "The pantry tap leaks", displayName: null, image: null, urgent: false, submitterRef: "x", status: "open", createdAt: iso(), topic: "Facilities", reply: null });
      expect(g).toMatchObject({ topic: "Facilities", reply: null });
      expect(await store.setGrievanceReply(g.id, "Plumber booked for Friday")).toBe(true);
      expect(await store.setGrievanceReply("missing", "x")).toBe(false);
      expect((await store.listGrievancesByIds([g.id], 5))[0]).toMatchObject({ topic: "Facilities", reply: "Plumber booked for Friday" });
    });

    it("counts each person's report of a post once", async () => {
      expect(await store.addNoticeReport("n1", "ref-a")).toBe(true);
      expect(await store.addNoticeReport("n1", "ref-a")).toBe(false);
      expect(await store.addNoticeReport("n1", "ref-b")).toBe(true);
      expect(await store.addNoticeReport("n2", "ref-a")).toBe(true);
      expect(await store.countNoticeReports()).toEqual({ n1: 2, n2: 1 });
      await store.clearNoticeReports("n1");
      expect(await store.countNoticeReports()).toEqual({ n2: 1 });
    });

    it("keeps Say hi opt-in and today's waves, invites and replies", async () => {
      await store.upsertEmployee(employee({ email: "a@innovinlabs.com" }));
      expect((await store.getEmployee("a@innovinlabs.com"))?.sayHi).toBe(false);
      expect(await store.setSayHi("a@innovinlabs.com", true)).toBe(true);
      expect((await store.getEmployee("a@innovinlabs.com"))?.sayHi).toBe(true);
      const at = iso();
      await store.addHi({ id: "h1", date: "2026-11-18", from: "a@innovinlabs.com", to: "b@innovinlabs.com", kind: "wave", atTime: null, reply: null, createdAt: at }, 10);
      await store.addHi({ id: "h2", date: "2026-11-18", from: "a@innovinlabs.com", to: "c@innovinlabs.com", kind: "chai", atTime: "now", reply: null, createdAt: iso(1000) }, 10);
      await store.addHi({ id: "h3", date: "2026-11-17", from: "a@innovinlabs.com", to: "b@innovinlabs.com", kind: "wave", atTime: null, reply: null, createdAt: iso(-86_400_000) }, 10);
      expect((await store.listHiFrom("2026-11-18", "a@innovinlabs.com")).map((h) => h.id).sort()).toEqual(["h1", "h2"]);
      expect((await store.listHiTo("2026-11-18", "c@innovinlabs.com")).map((h) => h.id)).toEqual(["h2"]);
      expect(await store.setHiReply("h2", "b@innovinlabs.com", "yes")).toBe(false); // not the recipient
      expect(await store.setHiReply("h1", "b@innovinlabs.com", "yes")).toBe(false); // a wave isn't an invite
      expect(await store.setHiReply("h2", "c@innovinlabs.com", "yes")).toBe(true);
      expect(await store.setHiReply("h2", "c@innovinlabs.com", "no")).toBe(false); // one reply
      expect((await store.listHiFrom("2026-11-18", "a@innovinlabs.com")).find((h) => h.id === "h2")?.reply).toBe("yes");
    });

    it("adds a Say hi only under the daily limit and once per person, and dates a reply", async () => {
      const hi = (id: string, to: string) => ({ id, date: "2026-11-18", from: "a@innovinlabs.com", to, kind: "chai" as const, atTime: "now", reply: null, createdAt: iso() });
      expect(await store.addHi(hi("x1", "b@innovinlabs.com"), 3)).not.toBeNull();
      expect(await store.addHi(hi("x2", "b@innovinlabs.com"), 3)).not.toBeNull();
      const [p, q] = await Promise.all([store.addHi(hi("x3", "c@innovinlabs.com"), 3), store.addHi(hi("x4", "d@innovinlabs.com"), 3)]);
      expect([p, q].filter(Boolean)).toHaveLength(1); // the limit holds when sends race
      expect(await store.listHiFrom("2026-11-18", "a@innovinlabs.com")).toHaveLength(3);
      expect(await store.setHiReply("x1", "b@innovinlabs.com", "yes")).toBe(true);
      const answered = (await store.listHiFrom("2026-11-18", "a@innovinlabs.com")).find((h) => h.id === "x1");
      expect(answered?.repliedAt).toBeTruthy();
    });

    it("keeps one plan override per person and date, and lists a date's overrides for everyone", async () => {
      await store.setPlanOverride("a@innovinlabs.com", "2026-11-18", true);
      await store.setPlanOverride("a@innovinlabs.com", "2026-11-18", false);
      await store.setPlanOverride("a@innovinlabs.com", "2026-11-19", true);
      await store.setPlanOverride("b@innovinlabs.com", "2026-11-18", true);
      expect(await store.listPlanOverrides("a@innovinlabs.com", "2026-11-01", "2026-11-30")).toEqual([
        { email: "a@innovinlabs.com", date: "2026-11-18", planned: false },
        { email: "a@innovinlabs.com", date: "2026-11-19", planned: true },
      ]);
      expect(await store.listPlanOverrides("a@innovinlabs.com", "2026-11-19", "2026-11-19")).toHaveLength(1);
      expect((await store.listPlanOverridesOn("2026-11-18")).map((r) => r.email).sort()).toEqual(["a@innovinlabs.com", "b@innovinlabs.com"]);
      await store.setPlanOverride("a@innovinlabs.com", "2026-11-18", null);
      expect(await store.listPlanOverridesOn("2026-11-18")).toEqual([{ email: "b@innovinlabs.com", date: "2026-11-18", planned: true }]);
    });

    it("keeps one sealed calendar token per admin and deletes it", async () => {
      const row = { email: "a@innovinlabs.com", ciphertext: "c1", iv: "i1", tag: "t1", kid: "k1", scope: "s", createdAt: iso() };
      expect(await store.getCalendarToken(row.email)).toBeNull();
      await store.saveCalendarToken(row);
      await store.saveCalendarToken({ ...row, ciphertext: "c2", createdAt: iso(1000) });
      expect(await store.getCalendarToken(row.email)).toEqual({ ...row, ciphertext: "c2", createdAt: iso(1000) });
      await store.saveCalendarToken({ ...row, email: "b@innovinlabs.com", createdAt: iso(500) });
      expect((await store.listCalendarTokens()).map((t) => t.email)).toEqual(["b@innovinlabs.com", "a@innovinlabs.com"]);
      expect(await store.deleteCalendarToken(row.email)).toBe(true);
      expect(await store.deleteCalendarToken(row.email)).toBe(false);
      expect(await store.getCalendarToken(row.email)).toBeNull();
    });

    it("keeps one Google invite record per event", async () => {
      const row = { eventId: "e1", owner: "a@innovinlabs.com", googleId: "abc123", generation: 0, state: "sent" as const, error: null, updatedAt: iso() };
      await store.setEventInvite(row);
      await store.setEventInvite({ ...row, state: "orphaned", updatedAt: iso(1) });
      expect(await store.getEventInvite("e1")).toEqual({ ...row, state: "orphaned", updatedAt: iso(1) });
      await store.setEventInvite({ ...row, eventId: "e2", state: "failed", error: "not-connected" });
      expect((await store.listEventInvites()).map((r) => r.eventId).sort()).toEqual(["e1", "e2"]);
      expect(await store.deleteEventInvite("e1")).toBe(true);
      expect(await store.getEventInvite("e1")).toBeNull();
    });

    it("marks a person as left and back", async () => {
      await store.upsertEmployee(employee({ email: "a@innovinlabs.com" }));
      expect((await store.getEmployee("a@innovinlabs.com"))?.leftOn).toBeNull();
      expect(await store.setLeftOn("a@innovinlabs.com", "2026-11-18")).toBe(true);
      expect((await store.getEmployee("a@innovinlabs.com"))?.leftOn).toBe("2026-11-18");
      expect(await store.setLeftOn("a@innovinlabs.com", null)).toBe(true);
      expect((await store.listEmployees())[0].leftOn).toBeNull();
      expect(await store.setLeftOn("nobody@innovinlabs.com", "2026-11-18")).toBe(false);
    });

    it("keeps one closed day per date and reports removals", async () => {
      const row = { date: "2026-11-27", reason: "Building maintenance", createdBy: "admin@innovinlabs.com", createdAt: iso() };
      expect(await store.addClosedDay(row)).toBe(true);
      expect(await store.addClosedDay({ ...row, reason: "Again" })).toBe(false);
      await store.addClosedDay({ ...row, date: "2026-12-01", reason: "Offsite" });
      expect(await store.listClosedDays("2026-11-01", "2026-11-30")).toEqual([row]);
      expect(await store.listClosedDays("2026-11-01", "2026-12-31")).toHaveLength(2);
      expect(await store.removeClosedDay("2026-11-27")).toBe(true);
      expect(await store.removeClosedDay("2026-11-27")).toBe(false);
      expect(await store.listClosedDays("2026-11-01", "2026-11-30")).toEqual([]);
    });

    it("keeps claims newest first, decides each once, and stores files with or without their bytes", async () => {
      const at = (m: number) => new Date(Date.UTC(2026, 11, 3, 9, m)).toISOString();
      const claim = { id: "c1", email: "a@innovinlabs.com", category: "Travel", purpose: "Cab to client", amountPaise: 45050, spentAt: at(0), status: "submitted" as const, decidedBy: null, decidedAt: null, reason: "", paidBy: null, paidAt: null, paidRef: "", createdAt: at(1), updatedAt: at(1) };
      await store.addClaim(claim);
      await store.addClaim({ ...claim, id: "c2", email: "b@innovinlabs.com", amountPaise: 120000, createdAt: at(2), updatedAt: at(2) });
      expect((await store.listClaims(null)).map((c) => c.id)).toEqual(["c2", "c1"]);
      expect(await store.listClaims("A@innovinlabs.com")).toEqual([claim]);
      expect(await store.getClaim("nope")).toBeNull();

      const approved = await store.updateClaim("c1", ["submitted"], { status: "approved", decidedBy: "admin@innovinlabs.com", decidedAt: at(5) }, at(5));
      expect(approved).toMatchObject({ status: "approved", decidedBy: "admin@innovinlabs.com", decidedAt: at(5), updatedAt: at(5), amountPaise: 45050 });
      // Already decided: a second admin's approve or reject does nothing.
      expect(await store.updateClaim("c1", ["submitted"], { status: "rejected", reason: "No" }, at(6))).toBeNull();
      expect(await store.updateClaim("c1", ["approved"], { status: "paid", paidBy: "admin@innovinlabs.com", paidAt: at(7), paidRef: "UTR123" }, at(7))).toMatchObject({ status: "paid", paidRef: "UTR123", paidAt: at(7) });
      expect(await store.updateClaim("nope", ["submitted"], { status: "withdrawn" }, at(8))).toBeNull();

      const bill = { id: "f1", claimId: "c1", kind: "bill" as const, name: "bill.jpg", mime: "image/jpeg", size: 3, storage: "db" as const, key: "", createdAt: at(1) };
      const proof = { ...bill, id: "f2", kind: "proof" as const, name: "upi.png", mime: "image/png", storage: "supabase" as const, key: "c1/f2", createdAt: at(2) };
      await store.addClaimFile(bill, "AQID");
      await store.addClaimFile(proof, null);
      expect(await store.listClaimFiles(["c1"])).toEqual([bill, proof]);
      expect(await store.listClaimFiles(["c2"])).toEqual([]);
      expect(await store.getClaimFile("f1")).toEqual({ row: bill, data: "AQID" });
      expect(await store.getClaimFile("f2")).toEqual({ row: proof, data: null });
      expect(await store.getClaimFile("nope")).toBeNull();
    });

    it("keeps devices with their accountable owner, updates them, and logs who had them, newest first", async () => {
      const at = (m: number) => new Date(Date.UTC(2026, 11, 3, 9, m)).toISOString();
      const phone = { id: "dev-1", kind: "company" as const, name: "iPhone 15 – QA", model: "iPhone 15", serial: "SN1", team: "QA", ownerEmail: "lead@innovinlabs.com", ownerAccepted: false, status: "ok" as const, note: "", createdBy: "admin@innovinlabs.com", createdAt: at(0), updatedAt: at(0) };
      const laptop = { ...phone, id: "dev-2", kind: "personal" as const, name: "MacBook Air", model: "", serial: "", team: "", ownerEmail: "a@innovinlabs.com", ownerAccepted: true };
      await store.addDevice(phone);
      await store.addDevice(laptop);
      expect((await store.listDevices()).map((d) => d.id)).toEqual(["dev-1", "dev-2"]);
      expect(await store.getDevice("dev-1")).toEqual(phone);
      expect(await store.getDevice("nope")).toBeNull();
      const accepted = await store.updateDevice("dev-1", { ownerAccepted: true, note: "Charger in the box" }, at(5));
      expect(accepted).toEqual({ ...phone, ownerAccepted: true, note: "Charger in the box", updatedAt: at(5) });
      expect(await store.updateDevice("dev-1", { ownerEmail: null, status: "damaged" }, at(6))).toMatchObject({ ownerEmail: null, status: "damaged" });
      expect(await store.updateDevice("nope", { note: "x" }, at(7))).toBeNull();

      await store.addDeviceLog({ id: "l1", deviceId: "dev-1", email: "b@innovinlabs.com", action: "taken", note: "", at: at(10) });
      await store.addDeviceLog({ id: "l2", deviceId: "dev-1", email: "b@innovinlabs.com", action: "returned", note: "Screen fine", at: at(20) });
      await store.addDeviceLog({ id: "l3", deviceId: "dev-2", email: "a@innovinlabs.com", action: "added", note: "", at: at(15) });
      expect((await store.listDeviceLog(["dev-1"], 10)).map((l) => l.id)).toEqual(["l2", "l1"]);
      expect((await store.listDeviceLog(null, 2)).map((l) => l.id)).toEqual(["l2", "l3"]);
      expect((await store.listDeviceLog(["dev-1"], 10))[0]).toEqual({ id: "l2", deviceId: "dev-1", email: "b@innovinlabs.com", action: "returned", note: "Screen fine", at: at(20) });

      const photo1 = { id: "df1", deviceId: "dev-1", logId: "l1", name: "front.jpg", mime: "image/jpeg", size: 3, storage: "db" as const, key: "", createdAt: at(10) };
      const photo2 = { ...photo1, id: "df2", logId: "l2", name: "back.png", mime: "image/png", storage: "supabase" as const, key: "dev-1/l2/df2", createdAt: at(20) };
      await store.addDeviceFile(photo1, "AQID");
      await store.addDeviceFile(photo2, null);
      expect(await store.listDeviceFiles(["dev-1"])).toEqual([photo1, photo2]);
      expect(await store.listDeviceFiles(["dev-2"])).toEqual([]);
      expect(await store.getDeviceFile("df1")).toEqual({ row: photo1, data: "AQID" });
      expect(await store.getDeviceFile("df2")).toEqual({ row: photo2, data: null });
      expect(await store.getDeviceFile("nope")).toBeNull();

      expect(await store.removeDevice("dev-2")).toBe(true);
      expect(await store.removeDevice("dev-2")).toBe(false);
      expect((await store.listDevices()).map((d) => d.id)).toEqual(["dev-1"]);
    });

    it("persists public notes while discarding anonymous authors and toggling one reaction per employee", async () => {
      const note = await store.addNotice({ id: uid(), kind: "quote", title: "", body: "Make things that matter", attribution: "", color: "yellow", anonymous: true, authorEmail: "a@innovinlabs.com", authorName: "Asha", createdAt: iso() });
      expect(note.authorEmail).toBeNull();
      expect(note.authorName).toBeNull();
      await store.addNotice({ ...note, id: uid(), anonymous: false, authorEmail: "b@innovinlabs.com", authorName: "Ben", createdAt: iso(1000) });
      const rows = await store.listNotices(20);
      expect(rows).toHaveLength(2);
      expect(rows[0].authorName).toBe("Ben");
      expect(await store.toggleNoticeReaction(note.id, "b@innovinlabs.com", "❤️")).toBe(true);
      expect(await store.toggleNoticeReaction(note.id, "c@innovinlabs.com", "❤️")).toBe(true);
      expect(await store.listNoticeReactions([note.id])).toHaveLength(2);
      await store.toggleNoticeReaction(note.id, "b@innovinlabs.com", "❤️");
      expect(await store.listNoticeReactions([note.id])).toEqual([{ noticeId: note.id, email: "c@innovinlabs.com", emoji: "❤️" }]);
      expect(await store.toggleNoticeReaction("missing", "b@innovinlabs.com", "❤️")).toBe(false);
      expect(await store.deleteNotice(note.id)).toBe(true);
      expect(await store.listNoticeReactions([note.id])).toEqual([]);
      expect(await store.deleteNotice(note.id)).toBe(false);
    });

    const attendance = (p: Partial<AttendanceRow> = {}): AttendanceRow => ({
      id: uid(),
      email: "a@innovinlabs.com",
      date: "2026-09-23",
      checkInAt: iso(),
      checkOutAt: null,
      lat: null,
      lng: null,
      accuracyM: null,
      ...p,
    });
    const grievance = (p: Partial<GrievanceRow> = {}): GrievanceRow => ({
      id: uid(),
      body: "Issue",
      displayName: null,
      image: null,
      urgent: false,
      submitterRef: "ref-1",
      status: "open",
      createdAt: iso(),
      ...p,
    });
    const wifi = (p: Partial<WifiRow> = {}): WifiRow => ({
      id: uid(),
      quality: "good",
      note: "",
      downMbps: null,
      upMbps: null,
      createdAt: iso(),
      ...p,
    });
    const away = (p: Partial<AwayRow> = {}): AwayRow => ({
      id: uid(),
      email: "a@innovinlabs.com",
      type: "leave",
      startDate: "2026-10-01",
      endDate: "2026-10-02",
      reason: "",
      leaveType: "cl",
      halfDay: false,
      days: 2,
      status: "pending",
      submitterRef: "ref-1",
      decidedBy: null,
      decidedAt: null,
      createdAt: iso(),
      ...p,
    });
    const employee = (p: Partial<EmployeeRow> = {}): EmployeeRow => ({
      email: "a@innovinlabs.com",
      name: "Asha",
      picture: "",
      role: "member",
      joinedOn: null,
      stepsOffset: 0,
      createdAt: iso(),
      lastSeenAt: iso(),
      ...p,
    });
    const event = (p: Partial<EventRow> = {}): EventRow => ({
      id: uid(),
      title: "Match screening",
      body: "",
      category: "sports",
      startsAt: iso(86_400_000),
      location: "",
      createdBy: "admin",
      createdAt: iso(),
      ...p,
    });

    describe("workspace", () => {
      it("merges profile edits without losing presence and isolates colleagues", async () => {
        await store.saveWorkspaceProfile("a@innovinlabs.com", { designation: "Product Designer", mode: "office", presenceDate: "2026-10-15" });
        await store.saveWorkspaceProfile("a@innovinlabs.com", { desk: "B12", project: "Portal" });
        expect(await store.getWorkspaceProfile("a@innovinlabs.com")).toMatchObject({ designation: "Product Designer", desk: "B12", mode: "office" });
        expect(await store.getWorkspaceProfile("b@innovinlabs.com")).toBeNull();
        expect(await store.listWorkspaceProfiles()).toHaveLength(1);
      });
    });

    describe("attendance", () => {
      it("keeps one row per person per day: repeat check-in is a no-op, check-in after checkout reopens it", async () => {
        const first = await store.checkIn(attendance());
        const again = await store.checkIn(attendance({ checkInAt: iso(60_000) }));
        expect(again.id).toBe(first.id);
        expect(again.checkInAt).toBe(first.checkInAt);
        expect(await store.listAttendance("2026-09-23")).toHaveLength(1);

        await store.checkOut("a@innovinlabs.com", "2026-09-23", iso(3_600_000));
        const reopened = await store.checkIn(attendance({ checkInAt: iso(4_000_000) }));
        // Same row — back in means in again, and the day still has exactly one record.
        expect(reopened.id).toBe(first.id);
        expect(reopened.checkInAt).toBe(iso(4_000_000));
        expect(reopened.checkOutAt).toBeNull();
        expect(await store.listAttendance("2026-09-23")).toHaveLength(1);
      });

      it("getAttendance returns the day's row in either state; checkOut closes it once", async () => {
        const row = await store.checkIn(attendance());
        expect((await store.getAttendance("a@innovinlabs.com", "2026-09-23"))?.id).toBe(row.id);
        expect(await store.getAttendance("b@innovinlabs.com", "2026-09-23")).toBeNull();
        const out = await store.checkOut("a@innovinlabs.com", "2026-09-23", iso(3_600_000));
        expect(out?.checkOutAt).toBe(iso(3_600_000));
        expect(await store.checkOut("a@innovinlabs.com", "2026-09-23", iso(4_000_000))).toBeNull();
        expect(await store.checkOut("nobody@innovinlabs.com", "2026-09-23", iso())).toBeNull();
        // The row still exists — checked out, not gone.
        expect((await store.getAttendance("a@innovinlabs.com", "2026-09-23"))?.checkOutAt).toBe(iso(3_600_000));
      });

      it("supports status-only checkOut without recording a check-out time", async () => {
        await store.checkIn(attendance({ email: "notime@innovinlabs.com" }));
        const out = await store.checkOut("notime@innovinlabs.com", "2026-09-23", null);
        expect(out).toMatchObject({ checkedOut: true, checkOutAt: null });
        expect(await store.checkOut("notime@innovinlabs.com", "2026-09-23", null)).toBeNull();
        expect(await store.getAttendance("notime@innovinlabs.com", "2026-09-23")).toMatchObject({ checkedOut: true, checkOutAt: null });
        const reopened = await store.checkIn(attendance({ email: "notime@innovinlabs.com", checkInAt: iso(5_000) }));
        expect(reopened).toMatchObject({ checkedOut: false, checkOutAt: null, checkInAt: iso(5_000) });
      });

      it("round-trips the check-in location, defaulting to null", async () => {
        await store.checkIn(attendance({ email: "loc@innovinlabs.com", lat: 12.935, lng: 77.624, accuracyM: 18 }));
        await store.checkIn(attendance({ email: "noloc@innovinlabs.com" }));
        const rows = await store.listAttendance("2026-09-23");
        expect(rows.find((r) => r.email === "loc@innovinlabs.com")).toMatchObject({ lat: 12.935, lng: 77.624, accuracyM: 18 });
        expect(rows.find((r) => r.email === "noloc@innovinlabs.com")).toMatchObject({ lat: null, lng: null, accuracyM: null });
      });

      it("lists one day ordered by check-in time, one row per person", async () => {
        await store.checkIn(attendance({ email: "late@innovinlabs.com", checkInAt: iso(120_000) }));
        await store.checkIn(attendance({ email: "early@innovinlabs.com", checkInAt: iso(0) }));
        await store.checkIn(attendance({ email: "other-day@innovinlabs.com", date: "2026-09-22" }));
        const rows = await store.listAttendance("2026-09-23");
        expect(rows.map((r) => r.email)).toEqual(["early@innovinlabs.com", "late@innovinlabs.com"]);
        expect(await store.getAttendance("early@innovinlabs.com", "2026-09-22")).toBeNull();
      });

      it("lists one person's days across a date range, one row per day", async () => {
        await store.checkIn(attendance({ date: "2026-09-01", checkInAt: iso(1000) }));
        await store.checkIn(attendance({ date: "2026-09-15", checkInAt: iso(2000) }));
        await store.checkOut("a@innovinlabs.com", "2026-09-15", iso(3000));
        // Re-checking in the same day folds into the same row, not a second one.
        await store.checkIn(attendance({ date: "2026-09-15", checkInAt: iso(5000) }));
        await store.checkIn(attendance({ date: "2026-09-30", checkInAt: iso(9000) }));
        await store.checkIn(attendance({ date: "2026-10-01", checkInAt: iso(9999) })); // outside
        await store.checkIn(attendance({ email: "other@innovinlabs.com", date: "2026-09-15" })); // someone else

        const rows = await store.listAttendanceRange("a@innovinlabs.com", "2026-09-01", "2026-09-30");
        expect(rows.map((r) => r.date)).toEqual(["2026-09-01", "2026-09-15", "2026-09-30"]);
        // The reopened day shows the latest check-in and is open again.
        expect(rows[1].checkInAt).toBe(iso(5000));
        expect(rows[1].checkOutAt).toBeNull();
        // The range is inclusive on both ends, and empty ranges are empty.
        expect(await store.listAttendanceRange("a@innovinlabs.com", "2026-09-15", "2026-09-15")).toHaveLength(1);
        expect(await store.listAttendanceRange("a@innovinlabs.com", "2026-08-01", "2026-08-31")).toEqual([]);
        expect(await store.listAttendanceRange("nobody@innovinlabs.com", "2026-09-01", "2026-09-30")).toEqual([]);
      });
    });

    describe("steps", () => {
      const steps = (p: Partial<StepsRow> = {}): StepsRow => ({
        id: uid(),
        email: "a@innovinlabs.com",
        date: "2026-09-23",
        hit: true,
        steps: null,
        createdAt: iso(),
        ...p,
      });

      it("upserts one row per person per day", async () => {
        await store.setSteps(steps({ steps: 9_500, hit: false }));
        const again = await store.setSteps(steps({ steps: 12_400, hit: true }));
        expect(again.steps).toBe(12_400);
        expect(again.hit).toBe(true);
        const all = await store.listSteps();
        expect(all).toHaveLength(1);
        expect(all[0].steps).toBe(12_400);
      });

      it("lists everyone newest day first, and one person's history with a limit", async () => {
        await store.setSteps(steps({ date: "2026-09-22" }));
        await store.setSteps(steps({ date: "2026-09-23", createdAt: iso(1000) }));
        await store.setSteps(steps({ email: "b@innovinlabs.com", date: "2026-09-23", hit: false }));
        const all = (await store.listSteps()).map((s) => `${s.email}:${s.date}`);
        // Same-date order between people is unspecified; the day ordering is not.
        expect(all.slice(0, 2).sort()).toEqual(["a@innovinlabs.com:2026-09-23", "b@innovinlabs.com:2026-09-23"]);
        expect(all[2]).toBe("a@innovinlabs.com:2026-09-22");
        const mine = await store.listStepsByEmail("a@innovinlabs.com", 1);
        expect(mine.map((s) => s.date)).toEqual(["2026-09-23"]);
      });

      it("legacy owner rows read back as admin", async () => {
        await store.upsertEmployee(employee({ email: "o@innovinlabs.com", role: "owner" as never }));
        expect((await store.getEmployee("o@innovinlabs.com"))!.role).toBe("admin");
        expect((await store.listEmployees()).find((e) => e.email === "o@innovinlabs.com")!.role).toBe("admin");
      });

      it("keeps a steps offset on the employee", async () => {
        expect(await store.setStepsOffset("ghost@innovinlabs.com", 10)).toBe(false);
        await store.upsertEmployee(employee());
        expect(await store.setStepsOffset("a@innovinlabs.com", 45)).toBe(true);
        expect((await store.getEmployee("a@innovinlabs.com"))?.stepsOffset).toBe(45);
        // A re-sign-in (upsert) must not wipe the admin-entered offset.
        await store.upsertEmployee(employee({ name: "Asha Renamed" }));
        expect((await store.getEmployee("a@innovinlabs.com"))?.stepsOffset).toBe(45);
      });
    });

    describe("grievances", () => {
      it("adds and lists newest first, preserving anonymity fields", async () => {
        await store.addGrievance(grievance({ body: "older", createdAt: iso(0) }));
        await store.addGrievance(grievance({ body: "newer", displayName: "Amit", createdAt: iso(5000) }));
        const rows = await store.listGrievances();
        expect(rows.map((g) => g.body)).toEqual(["newer", "older"]);
        expect(rows[1].displayName).toBeNull();
        expect(rows[0].displayName).toBe("Amit");
      });

      it("sorts urgent above normal, then newest first", async () => {
        await store.addGrievance(grievance({ body: "old normal", createdAt: iso(0) }));
        await store.addGrievance(grievance({ body: "urgent but oldest", urgent: true, createdAt: iso(500) }));
        await store.addGrievance(grievance({ body: "new normal", createdAt: iso(3000) }));
        await store.addGrievance(grievance({ body: "urgent newest", urgent: true, createdAt: iso(2000) }));
        expect((await store.listGrievances()).map((g) => g.body)).toEqual([
          "urgent newest",
          "urgent but oldest",
          "new normal",
          "old normal",
        ]);
      });

      it("never stores a device-linked submitter ref — rows are always 'anon'", async () => {
        await store.addGrievance(grievance({ submitterRef: "ref-1" }));
        await store.addGrievance(grievance({ submitterRef: "sha256-of-device", displayName: "Amit" }));
        const rows = await store.listGrievances();
        expect(rows.every((g) => g.submitterRef === "anon")).toBe(true);
      });

      it("round-trips an attached image, defaulting to null", async () => {
        await store.addGrievance(grievance({ body: "with photo", image: "data:image/jpeg;base64,abc" }));
        await store.addGrievance(grievance({ body: "no photo", createdAt: iso(1000) }));
        const rows = await store.listGrievances();
        expect(rows.find((g) => g.body === "with photo")?.image).toBe("data:image/jpeg;base64,abc");
        expect(rows.find((g) => g.body === "no photo")?.image).toBeNull();
        const mine = await store.listGrievancesByIds(rows.map((g) => g.id), 10);
        expect(mine.find((g) => g.body === "with photo")?.image).toBe("data:image/jpeg;base64,abc");
      });

      it("keeps a signed-in employee's RSVP unique across devices and recognizes legacy references", async () => {
        const e = await store.addEvent(event());
        await store.setRsvp(e.id, "device-a", "a@innovinlabs.com", true);
        expect(await store.myRsvpEventIds("account-a", "a@innovinlabs.com")).toContain(e.id);
        await store.setRsvp(e.id, "account-a", "a@innovinlabs.com", true);
        expect((await store.rsvpCounts([e.id]))[e.id]).toBe(1);
        await store.setRsvp(e.id, "another-device", "a@innovinlabs.com", false);
        expect((await store.rsvpCounts([e.id]))[e.id] ?? 0).toBe(0);
      });

      it("keeps going and not going as answers, one per person, and takes an answer back", async () => {
        const e = await store.addEvent(event());
        const other = await store.addEvent(event());
        await store.setRsvp(e.id, "ref-a", "a@innovinlabs.com", true);
        await store.setRsvp(e.id, "ref-b", "b@innovinlabs.com", false);
        await store.setRsvp(other.id, "ref-a", "a@innovinlabs.com", false);
        expect((await store.listRsvps(e.id)).map((r) => [r.email, r.going])).toEqual([["a@innovinlabs.com", true], ["b@innovinlabs.com", false]]);
        expect(await store.rsvpCounts([e.id, other.id])).toEqual({ [e.id]: 1 });
        expect(await store.myRsvpEventIds("ref-b", "b@innovinlabs.com")).not.toContain(e.id);
        expect(await store.myRsvpEventIds("ref-a", "a@innovinlabs.com")).toEqual([e.id]);
        // Changing your mind from another device replaces the answer.
        await store.setRsvp(e.id, "ref-b2", "b@innovinlabs.com", true);
        expect((await store.listRsvps(e.id)).filter((r) => r.email === "b@innovinlabs.com").map((r) => r.going)).toEqual([true]);
        expect((await store.listRsvpsFor([e.id, other.id])).map((r) => `${r.eventId === e.id ? "e" : "o"}:${r.email}:${r.going}`).sort())
          .toEqual(["e:a@innovinlabs.com:true", "e:b@innovinlabs.com:true", "o:a@innovinlabs.com:false"]);
        await store.setRsvp(e.id, "ref-a", "a@innovinlabs.com", null);
        expect((await store.listRsvps(e.id)).map((r) => r.email)).toEqual(["b@innovinlabs.com"]);
        expect(await store.listRsvpsFor([])).toEqual([]);
      });

      it("stores an event's end time and lets an edit change or clear it", async () => {
        const startsAt = iso(86_400_000), endsAt = iso(86_400_000 + 5_400_000);
        const e = await store.addEvent(event({ startsAt, endsAt }));
        expect((await store.getEvent(e.id))?.endsAt).toBe(endsAt);
        const later = iso(86_400_000 + 7_200_000);
        const changed = await store.updateEvent(e.id, e.createdAt, { title: e.title, body: e.body, category: e.category, startsAt, endsAt: later, location: e.location }, iso(1000));
        expect(changed?.endsAt).toBe(later);
        const cleared = await store.updateEvent(e.id, iso(1000), { title: e.title, body: e.body, category: e.category, startsAt, endsAt: null, location: e.location }, iso(2000));
        expect(cleared?.endsAt ?? null).toBeNull();
        expect((await store.getEvent((await store.addEvent(event())).id))?.endsAt ?? null).toBeNull();
      });

      it("updates status and reports unknown ids", async () => {
        const g = await store.addGrievance(grievance());
        expect(await store.setGrievanceStatus(g.id, "resolved")).toBe(true);
        expect((await store.listGrievances())[0].status).toBe("resolved");
        expect(await store.setGrievanceStatus("missing", "resolved")).toBe(false);
      });

      it("looks grievances up by id list, newest first, with a limit", async () => {
        const g1 = await store.addGrievance(grievance({ body: "one", createdAt: iso(0) }));
        await store.addGrievance(grievance({ body: "not asked for", createdAt: iso(1000) }));
        const g2 = await store.addGrievance(grievance({ body: "two", createdAt: iso(2000) }));
        const g3 = await store.addGrievance(grievance({ body: "three", createdAt: iso(3000) }));
        expect((await store.listGrievancesByIds([g1.id, g2.id, g3.id], 2)).map((g) => g.body)).toEqual(["three", "two"]);
        expect(await store.listGrievancesByIds(["missing"], 10)).toEqual([]);
        expect(await store.listGrievancesByIds([], 10)).toEqual([]);
      });
    });

    describe("wifi & announcements", () => {
      it("stores reports with optional speeds, lets the sender add area/note while New, newest first, limited", async () => {
        const added = await store.addWifi(wifi({ quality: "poor", note: "slow", downMbps: 12.5, createdAt: iso(0), email: "a@innovinlabs.com", status: "new", issue: "Slow speed", delayMs: 140 }));
        await store.addWifi(wifi({ createdAt: iso(1000) }));
        const updated = await store.updateWifi(added.id, "a@innovinlabs.com", { area: "Pantry", note: "Updated note" });
        expect(updated).toMatchObject({ id: added.id, area: "Pantry", note: "Updated note", email: "a@innovinlabs.com", issue: "Slow speed", delayMs: 140, status: "new" });
        expect(await store.updateWifi("missing", "a@innovinlabs.com", { area: null, note: "x" })).toBeNull();
        // Someone else can't change it.
        expect(await store.updateWifi(added.id, "b@innovinlabs.com", { area: "Balcony", note: "x" })).toBeNull();
        const rows = await store.listWifi(10);
        expect(rows.map((r) => r.quality)).toEqual(["good", "poor"]);
        expect(rows[1]).toMatchObject({ note: "Updated note", area: "Pantry", downMbps: 12.5, upMbps: null });
        // An older, anonymous report reads with no name and no status.
        expect(rows[0]).toMatchObject({ email: null, status: null, ackAt: null, fixedAt: null, followUp: null });
        expect(await store.listWifi(1)).toHaveLength(1);
      });

      it("lists only your own Wi-Fi reports", async () => {
        await store.addWifi(wifi({ email: "a@innovinlabs.com", status: "new", createdAt: iso(0) }));
        await store.addWifi(wifi({ email: "a@innovinlabs.com", status: "new", createdAt: iso(1000) }));
        await store.addWifi(wifi({ email: "b@innovinlabs.com", status: "new" }));
        await store.addWifi(wifi({}));
        const mine = await store.listWifiByEmail("a@innovinlabs.com", 10);
        expect(mine).toHaveLength(2);
        expect(mine.every((r) => r.email === "a@innovinlabs.com")).toBe(true);
        expect(mine[0].createdAt > mine[1].createdAt).toBe(true);
        expect(await store.listWifiByEmail("a@innovinlabs.com", 1)).toHaveLength(1);
      });

      it("decides a Wi-Fi report once: Acknowledge only from New, Fixed from New or Acknowledged", async () => {
        const a = await store.addWifi(wifi({ email: "a@innovinlabs.com", status: "new" }));
        const b = await store.addWifi(wifi({ email: "b@innovinlabs.com", status: "new" }));
        const old = await store.addWifi(wifi({}));
        const acked = await store.setWifiStatus([a.id, old.id], "ack", "Priya R", iso(10));
        expect(acked.map((r) => r.id)).toEqual([a.id]);
        expect(acked[0]).toMatchObject({ status: "ack", ackBy: "Priya R" });
        expect(await store.setWifiStatus([a.id], "ack", "Someone else", iso(20))).toEqual([]);
        // Fixing a New report fills in the acknowledgement too, so the tracker has no gap.
        const fixed = await store.setWifiStatus([a.id, b.id], "fixed", "Priya R", iso(30), "Restarted the router");
        expect(fixed.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
        const fb = fixed.find((r) => r.id === b.id)!;
        expect(fb).toMatchObject({ status: "fixed", fixedBy: "Priya R", fixNote: "Restarted the router", ackBy: "Priya R" });
        expect(fb.ackAt).toBe(fb.fixedAt);
        const fa = fixed.find((r) => r.id === a.id)!;
        expect(Date.parse(fa.ackAt!)).toBe(Date.parse(iso(10)));
        expect(await store.setWifiStatus([a.id], "fixed", "Again", iso(40))).toEqual([]);
        expect(await store.setWifiStatus([], "ack", "x", iso(50))).toEqual([]);
        // A fixed report can't be edited by its sender any more.
        expect(await store.updateWifi(a.id, "a@innovinlabs.com", { area: "Pantry", note: "x" })).toBeNull();
      });

      it("keeps an admin's latest follow-up on a named report only", async () => {
        const a = await store.addWifi(wifi({ email: "a@innovinlabs.com", status: "new" }));
        const old = await store.addWifi(wifi({}));
        await store.setWifiFollowUp(a.id, "Is it still slow?", "Priya R", iso(10));
        const row = await store.setWifiFollowUp(a.id, "We're on it", "Priya R", iso(20));
        expect(row).toMatchObject({ followUp: "We're on it", followUpBy: "Priya R" });
        expect(Date.parse(row!.followUpAt!)).toBe(Date.parse(iso(20)));
        expect(await store.setWifiFollowUp(old.id, "Hello?", "Priya R", iso(30))).toBeNull();
        expect(await store.setWifiFollowUp("missing", "Hello?", "Priya R", iso(30))).toBeNull();
      });

      it("lets only the sender answer, once acknowledged, fixed or followed up; still slow reopens a fixed report", async () => {
        const a = await store.addWifi(wifi({ email: "a@innovinlabs.com", status: "new" }));
        const old = await store.addWifi(wifi({}));
        // New with no follow-up: nothing to answer yet.
        expect(await store.replyWifi(a.id, "a@innovinlabs.com", "still", null, iso(5))).toBeNull();
        await store.setWifiFollowUp(a.id, "Is it still slow?", "Priya R", iso(10));
        expect(await store.replyWifi(a.id, "b@innovinlabs.com", "still", null, iso(15))).toBeNull();
        expect(await store.replyWifi(old.id, "a@innovinlabs.com", "still", null, iso(15))).toBeNull();
        const still = await store.replyWifi(a.id, "a@innovinlabs.com", "still", "Calls freeze", iso(20));
        expect(still).toMatchObject({ reply: "still", replyNote: "Calls freeze", status: "new", reopenedAt: null });
        expect(Date.parse(still!.replyAt!)).toBe(Date.parse(iso(20)));
        await store.setWifiStatus([a.id], "ack", "Priya R", iso(30));
        expect(await store.replyWifi(a.id, "a@innovinlabs.com", "still", null, iso(35))).toMatchObject({ status: "ack", reopenedAt: null });
        await store.setWifiStatus([a.id], "fixed", "Priya R", iso(40), "Restarted");
        const better = await store.replyWifi(a.id, "a@innovinlabs.com", "better", null, iso(45));
        expect(better).toMatchObject({ reply: "better", replyNote: null, status: "fixed" });
        const reopened = await store.replyWifi(a.id, "a@innovinlabs.com", "still", null, iso(50));
        expect(reopened).toMatchObject({ reply: "still", status: "new", fixNote: "Restarted", fixedBy: "Priya R" });
        expect(Date.parse(reopened!.reopenedAt!)).toBe(Date.parse(iso(50)));
        // Reopened reports can be acknowledged again.
        expect(await store.setWifiStatus([a.id], "ack", "Priya R", iso(60))).toHaveLength(1);
      });

      it("saves office checks, lists them by time and by person, and lets only the runner set the area that day", async () => {
        const check = (p: Partial<WifiCheckRow> = {}): WifiCheckRow => ({ id: uid(), email: "a@innovinlabs.com", createdAt: iso(), downMbps: 80, upMbps: 30, delayMs: 20, area: null, reportId: null, ...p });
        const a1 = await store.addWifiCheck(check({ createdAt: iso(0), downMbps: 18.4, reportId: "r-1" }));
        await store.addWifiCheck(check({ createdAt: iso(1000), area: "Pantry" }));
        await store.addWifiCheck(check({ email: "b@innovinlabs.com", createdAt: iso(2000), upMbps: null, delayMs: null }));
        expect(a1).toMatchObject({ downMbps: 18.4, reportId: "r-1", area: null });
        const all = await store.listWifiChecks(iso(0));
        expect(all.map((c) => c.email)).toEqual(["b@innovinlabs.com", "a@innovinlabs.com", "a@innovinlabs.com"]);
        expect(all[0]).toMatchObject({ upMbps: null, delayMs: null, area: null, reportId: null });
        expect(await store.listWifiChecks(iso(1000))).toHaveLength(2);
        const mine = await store.listWifiChecksByEmail("a@innovinlabs.com", 10);
        expect(mine.map((c) => c.area)).toEqual(["Pantry", null]);
        expect(await store.listWifiChecksByEmail("a@innovinlabs.com", 1)).toHaveLength(1);
        expect(await store.setWifiCheckArea(a1.id, "a@innovinlabs.com", "Meeting room", iso(0))).toMatchObject({ area: "Meeting room" });
        expect(await store.setWifiCheckArea(a1.id, "a@innovinlabs.com", null, iso(0))).toMatchObject({ area: null });
        expect(await store.setWifiCheckArea(a1.id, "b@innovinlabs.com", "Pantry", iso(0))).toBeNull();
        expect(await store.setWifiCheckArea(a1.id, "a@innovinlabs.com", "Pantry", iso(500))).toBeNull();
        expect(await store.setWifiCheckArea("missing", "a@innovinlabs.com", "Pantry", iso(0))).toBeNull();
      });

      it("adds, lists newest first and deletes announcements", async () => {
        const a = await store.addAnnouncement({ id: uid(), title: "Old", body: "", tag: "Office", createdAt: iso(0) });
        await store.addAnnouncement({ id: uid(), title: "New", body: "Details", tag: "Safety", createdAt: iso(1000) });
        expect((await store.listAnnouncements(10)).map((x) => x.title)).toEqual(["New", "Old"]);
        expect(await store.getAnnouncement(a.id)).toMatchObject({title:"Old"});
        expect(await store.getAnnouncement("missing")).toBeNull();
        await store.deleteAnnouncement(a.id);
        await store.deleteAnnouncement("missing");
        expect((await store.listAnnouncements(10)).map((x) => x.title)).toEqual(["New"]);
      });
    });

    describe("feed, tea, snacks and reading", () => {
      const notice = (p: Partial<import("@/lib/types").NoticeRow> = {}) => ({ id: uid(), kind: "quote" as const, title: "", body: "Hello", attribution: "", color: "yellow" as const, anonymous: false, authorEmail: "a@innovinlabs.com", authorName: "Asha", createdAt: iso(), ...p });

      it("stores kudos, polls and photo notes as notices, keeping their extra fields", async () => {
        await store.addNotice(notice({ kind: "kudos", toEmail: "b@innovinlabs.com", toName: "Bala", project: "Inhouse Mobile" }));
        await store.addNotice(notice({ kind: "poll", options: ["Biryani", "Pizza"], closesAt: iso(86_400_000), createdAt: iso(1000) }));
        await store.addNotice(notice({ image: "data:image/jpeg;base64,AAAA", project: "Ops Portal", createdAt: iso(2000) }));
        const rows = await store.listNotices(10);
        expect(rows.map((r) => r.kind)).toEqual(["quote", "poll", "kudos"]);
        expect(rows[0]).toMatchObject({ image: "data:image/jpeg;base64,AAAA", project: "Ops Portal" });
        expect(rows[1]).toMatchObject({ options: ["Biryani", "Pizza"], closesAt: iso(86_400_000) });
        expect(rows[2]).toMatchObject({ toEmail: "b@innovinlabs.com", toName: "Bala", project: "Inhouse Mobile" });
      });

      it("filters notices by kind and by occasion, keeping the occasion on a wish", async () => {
        await store.addNotice(notice({ kind: "kudos", toEmail: "b@innovinlabs.com", body: "Great demo" }));
        await store.addNotice(notice({ kind: "kudos", toEmail: "b@innovinlabs.com", body: "Happy birthday!", occasion: "birthday", createdAt: iso(1000) }));
        await store.addNotice(notice({ kind: "poll", options: ["A", "B"], createdAt: iso(2000) }));
        await store.addNotice(notice({ createdAt: iso(3000) }));
        expect((await store.listNotices(10)).map((r) => r.kind)).toEqual(["quote", "poll", "kudos", "kudos"]);
        expect((await store.listNotices(10, { kinds: ["poll"] })).map((r) => r.kind)).toEqual(["poll"]);
        const wishes = await store.listNotices(10, { kinds: ["kudos"], occasion: "only" });
        expect(wishes).toHaveLength(1);
        expect(wishes[0]).toMatchObject({ body: "Happy birthday!", occasion: "birthday" });
        expect((await store.listNotices(10, { occasion: "exclude" })).map((r) => r.body)).not.toContain("Happy birthday!");
        expect(await store.listNotices(10, { occasion: "exclude" })).toHaveLength(3);
        expect(await store.listNotices(1, { kinds: ["kudos"], occasion: "exclude" })).toMatchObject([{ body: "Great demo" }]);
      });

      it("updates only a Feedback item's status, reply and decision time", async () => {
        const item = await store.addNotice(notice({ kind: "suggestion", body: "More plug points", category: "Office", status: "open" }));
        await store.addNotice(notice({ kind: "suggestion", body: "Untouched", createdAt: iso(1000) }));
        const at = iso(5000);
        expect(await store.updateNotice(item.id, { status: "planned", reply: "Next month", decidedAt: at })).toBe(true);
        // Fields outside the patch can't be changed through it.
        expect(await store.updateNotice(item.id, { body: "Hacked", authorEmail: "x@innovinlabs.com" } as never)).toBe(true);
        const rows = await store.listNotices(10, { kinds: ["suggestion"] });
        expect(rows.find((r) => r.id === item.id)).toMatchObject({ body: "More plug points", category: "Office", status: "planned", reply: "Next month", decidedAt: at, authorEmail: "a@innovinlabs.com" });
        expect(rows.find((r) => r.id !== item.id)).toMatchObject({ body: "Untouched" });
        expect(rows.find((r) => r.id !== item.id)?.status).toBeUndefined();
        expect(await store.updateNotice(item.id, { reply: null })).toBe(true);
        expect((await store.listNotices(10, { kinds: ["suggestion"] })).find((r) => r.id === item.id)).toMatchObject({ status: "planned", reply: null });
        expect(await store.updateNotice("missing", { status: "done" })).toBe(false);
      });

      it("one poll vote per person: a new vote replaces the old one, null takes it back", async () => {
        const poll = await store.addNotice(notice({ kind: "poll", options: ["A", "B", "C"] }));
        expect(await store.votePoll(poll.id, "a@innovinlabs.com", 0)).toBe(true);
        expect(await store.votePoll(poll.id, "a@innovinlabs.com", 2)).toBe(true);
        expect(await store.votePoll(poll.id, "b@innovinlabs.com", 2)).toBe(true);
        expect(await store.votePoll("missing", "a@innovinlabs.com", 0)).toBe(false);
        let votes = await store.listPollVotes([poll.id]);
        expect(votes.filter((v) => v.option === 2)).toHaveLength(2);
        expect(votes.find((v) => v.email === "a@innovinlabs.com")?.option).toBe(2);
        await store.votePoll(poll.id, "a@innovinlabs.com", null);
        votes = await store.listPollVotes([poll.id]);
        expect(votes.map((v) => v.email)).toEqual(["b@innovinlabs.com"]);
        await store.deleteNotice(poll.id);
        expect(await store.listPollVotes([poll.id])).toEqual([]);
      });

      it("clears report counts when a reported notice is deleted", async () => {
        const reported = await store.addNotice(notice({ body: "Remove this" }));
        const kept = await store.addNotice(notice({ body: "Keep that" }));
        await store.addNoticeReport(reported.id, "ref-a");
        await store.addNoticeReport(kept.id, "ref-a");
        expect(await store.countNoticeReports()).toEqual({ [reported.id]: 1, [kept.id]: 1 });
        expect(await store.deleteNotice(reported.id)).toBe(true);
        expect(await store.countNoticeReports()).toEqual({ [kept.id]: 1 });
      });

      it("tea: one place per person per day, and leaving the round removes it", async () => {
        await store.setTea("2026-09-23", "a@innovinlabs.com", true);
        await store.setTea("2026-09-23", "a@innovinlabs.com", true);
        await store.setTea("2026-09-23", "b@innovinlabs.com", true);
        await store.setTea("2026-09-24", "a@innovinlabs.com", true);
        expect((await store.listTea("2026-09-23")).map((t) => t.email).sort()).toEqual(["a@innovinlabs.com", "b@innovinlabs.com"]);
        await store.setTea("2026-09-23", "a@innovinlabs.com", false);
        expect((await store.listTea("2026-09-23")).map((t) => t.email)).toEqual(["b@innovinlabs.com"]);
      });

      it("snacks: items move between suggested, shelf and dismissed; votes toggle per voter and can be cleared", async () => {
        const item = await store.addSnack({ id: uid(), name: "Makhana", note: "", status: "suggested", orderedAt: null, createdAt: iso() });
        expect(await store.toggleSnackVote(item.id, "ref-1")).toBe(true);
        expect(await store.toggleSnackVote(item.id, "ref-2")).toBe(true);
        expect(await store.toggleSnackVote(item.id, "ref-1")).toBe(false);
        expect(await store.toggleSnackVote("missing", "ref-1")).toBeNull();
        expect((await store.listSnackVotes()).filter((v) => v.itemId === item.id).map((v) => v.voterRef)).toEqual(["ref-2"]);
        expect(await store.setSnackStatus(item.id, "shelf", null)).toBe(true);
        expect(await store.setSnackStatus(item.id, "shelf", iso(1000))).toBe(true);
        expect((await store.getSnack(item.id))).toMatchObject({ status: "shelf", orderedAt: iso(1000) });
        await store.clearSnackVotes(item.id);
        expect((await store.listSnackVotes()).filter((v) => v.itemId === item.id)).toEqual([]);
        expect(await store.setSnackStatus("missing", "dismissed", null)).toBe(false);
        expect((await store.listSnacks()).map((s) => s.name)).toEqual(["Makhana"]);
      });

      it("snacks: menu fields default on read, are saved on add and edited field by field", async () => {
        const plain = await store.addSnack({ id: uid(), name: "Tea biscuit", note: "", status: "shelf", orderedAt: null, createdAt: iso() });
        expect(await store.getSnack(plain.id)).toMatchObject({ price: null, section: null, veg: true, emoji: null, minQty: null, offOn: null });
        const deal = await store.addSnack({ id: uid(), name: "Cold coffee", note: "", status: "shelf", orderedAt: null, createdAt: iso(1),
          price: 45, section: "drinks", veg: true, emoji: "🧋", minQty: 5, offOn: null });
        expect(await store.getSnack(deal.id)).toMatchObject({ price: 45, section: "drinks", emoji: "🧋", minQty: 5 });
        expect(await store.updateSnack(deal.id, { price: 40, minQty: null, offOn: "2026-11-18", veg: false })).toBe(true);
        expect(await store.getSnack(deal.id)).toMatchObject({ name: "Cold coffee", price: 40, section: "drinks", veg: false, emoji: "🧋", minQty: null, offOn: "2026-11-18" });
        expect(await store.updateSnack(deal.id, { name: "Iced coffee", note: "less sugar", section: null })).toBe(true);
        expect(await store.getSnack(deal.id)).toMatchObject({ name: "Iced coffee", note: "less sugar", section: null, price: 40 });
        expect(await store.updateSnack("missing", { price: 10 })).toBe(false);
        // The chosen photo: kept on the item, replaced, and cleared.
        expect((await store.getSnack(plain.id))?.photo).toBeNull();
        expect(await store.updateSnack(plain.id, { photo: { q: "tea biscuit", i: 2 } })).toBe(true);
        expect((await store.getSnack(plain.id))?.photo).toEqual({ q: "tea biscuit", i: 2 });
        expect(await store.updateSnack(plain.id, { photo: null })).toBe(true);
        expect((await store.getSnack(plain.id))?.photo).toBeNull();
      });

      it("reading: one row per person per book, updated in place and removable", async () => {
        const book = await store.addBook({ id: uid(), title: "Deep Work", author: "Cal Newport", createdAt: iso() });
        expect((await store.listBooks()).map((b) => b.title)).toEqual(["Deep Work"]);
        await store.setReading({ email: "a@innovinlabs.com", bookId: book.id, status: "reading", page: 10, pages: 300, updatedAt: iso() });
        await store.setReading({ email: "a@innovinlabs.com", bookId: book.id, status: "done", page: 300, pages: 300, updatedAt: iso(1000) });
        await store.setReading({ email: "b@innovinlabs.com", bookId: book.id, status: "want", page: 0, pages: 0, updatedAt: iso() });
        const rows = await store.listReadings();
        expect(rows).toHaveLength(2);
        expect(rows.find((r) => r.email === "a@innovinlabs.com")).toMatchObject({ status: "done", page: 300, updatedAt: iso(1000) });
        await store.clearReading("b@innovinlabs.com", book.id);
        expect((await store.listReadings()).map((r) => r.email)).toEqual(["a@innovinlabs.com"]);
      });

      it("a birthday is day and month only, shown unless hidden, and both survive a re-sign-in", async () => {
        await store.upsertEmployee({ email: "a@innovinlabs.com", name: "Asha", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: iso(), lastSeenAt: iso() });
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: null, hideBirthday: false });
        expect(await store.setBirthday("a@innovinlabs.com", "03-14")).toBe(true);
        expect(await store.setBirthday("nobody@innovinlabs.com", "03-14")).toBe(false);
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: "03-14", hideBirthday: false });
        expect(await store.setBirthdayHidden("a@innovinlabs.com", true)).toBe(true);
        expect(await store.setBirthdayHidden("nobody@innovinlabs.com", true)).toBe(false);
        await store.upsertEmployee({ email: "a@innovinlabs.com", name: "Asha", picture: "", role: "member", joinedOn: null, stepsOffset: 0, createdAt: iso(), lastSeenAt: iso(60_000) });
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ birthday: "03-14", hideBirthday: true });
        expect(await store.setBirthdayHidden("a@innovinlabs.com", false)).toBe(true);
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ hideBirthday: false });
      });
    });

    describe("office days", () => {
      it("markDay sets the day's mode once per person per day, and a later mark replaces it", async () => {
        const first = await store.markDay(attendance({ declaredMode: "office", source: "wifi" }));
        expect(first).toMatchObject({ declaredMode: "office", source: "wifi", checkOutAt: null, officeAt: null });
        const changed = await store.markDay(attendance({ id: uid(), declaredMode: "remote", source: "self", checkInAt: iso(60_000) }));
        expect(changed.id).toBe(first.id);
        expect(changed).toMatchObject({ declaredMode: "remote", source: "self", checkInAt: iso(60_000), officeAt: null });
        const upgraded = await store.markDay(attendance({ id: uid(), declaredMode: "office", source: "location", checkInAt: iso(60_000), officeAt: iso(120_000) }));
        expect(upgraded.id).toBe(first.id);
        expect(upgraded).toMatchObject({ declaredMode: "office", source: "location", checkInAt: iso(60_000), officeAt: iso(120_000) });
        expect(await store.listAttendance("2026-09-23")).toHaveLength(1);
      });

      it("markDay reopens a day that was checked out under the old flow", async () => {
        await store.checkIn(attendance({ declaredMode: "office" }));
        await store.checkOut("a@innovinlabs.com", "2026-09-23", iso(3_600_000));
        const marked = await store.markDay(attendance({ id: uid(), declaredMode: "office", source: "location", lat: 12.9, lng: 77.6, accuracyM: 20 }));
        expect(marked).toMatchObject({ checkOutAt: null, declaredMode: "office", source: "location", lat: 12.9, lng: 77.6 });
      });

      it("clearDay removes only that person's day", async () => {
        await store.markDay(attendance({ declaredMode: "office", source: "wifi" }));
        await store.markDay(attendance({ id: uid(), email: "b@innovinlabs.com", declaredMode: "office", source: "wifi" }));
        expect(await store.clearDay("a@innovinlabs.com", "2026-09-23")).toBe(true);
        expect(await store.clearDay("a@innovinlabs.com", "2026-09-23")).toBe(false);
        expect(await store.getAttendance("a@innovinlabs.com", "2026-09-23")).toBeNull();
        expect(await store.getAttendance("b@innovinlabs.com", "2026-09-23")).not.toBeNull();
      });

      it("old rows without a source read as null", async () => {
        const row = await store.checkIn(attendance());
        expect(row.source ?? null).toBeNull();
      });

      it("keeps a log of changed days, newest first, per person", async () => {
        await store.addAttendanceChange({ id: uid(), email: "a@innovinlabs.com", date: "2026-09-21", from: null, to: "office", by: "a@innovinlabs.com", kind: "late", at: iso() });
        await store.addAttendanceChange({ id: uid(), email: "a@innovinlabs.com", date: "2026-09-22", from: "remote", to: null, by: "admin@innovinlabs.com", kind: "admin", at: iso(60_000) });
        await store.addAttendanceChange({ id: uid(), email: "b@innovinlabs.com", date: "2026-09-22", from: null, to: "remote", by: "b@innovinlabs.com", kind: "late", at: iso(120_000) });
        const mine = await store.listAttendanceChanges("a@innovinlabs.com", 10);
        expect(mine.map((c) => c.date)).toEqual(["2026-09-22", "2026-09-21"]);
        expect(mine[0]).toMatchObject({ from: "remote", to: null, by: "admin@innovinlabs.com", kind: "admin", at: iso(60_000) });
        expect(await store.listAttendanceChanges("a@innovinlabs.com", 1)).toHaveLength(1);
      });

      it("a person has regular office days: none by default, and they survive a re-sign-in", async () => {
        const created = await store.upsertEmployee(employee());
        expect(created.officeDays).toEqual([]);
        expect(created.officeExempt).toBe(false);
        expect(await store.setOfficeDays("a@innovinlabs.com", [2, 0])).toBe(true);
        expect(await store.setOfficeDays("nobody@innovinlabs.com", [1])).toBe(false);
        await store.upsertEmployee(employee({ lastSeenAt: iso(60_000) }));
        expect((await store.getEmployee("a@innovinlabs.com"))?.officeDays).toEqual([0, 2]);
        expect((await store.listEmployees())[0].officeDays).toEqual([0, 2]);
      });

      it("an admin can exempt someone from the office-day target, and it survives a re-sign-in", async () => {
        await store.upsertEmployee(employee());
        expect(await store.setOfficeExempt("a@innovinlabs.com", true)).toBe(true);
        expect(await store.setOfficeExempt("nobody@innovinlabs.com", true)).toBe(false);
        await store.upsertEmployee(employee({ lastSeenAt: iso(60_000) }));
        expect((await store.getEmployee("a@innovinlabs.com"))?.officeExempt).toBe(true);
        expect(await store.setOfficeExempt("a@innovinlabs.com", false)).toBe(true);
        expect((await store.listEmployees())[0].officeExempt).toBe(false);
      });
    });

    describe("employees", () => {
      it("creates on first sign-in, then refreshes name/picture/lastSeenAt but keeps createdAt", async () => {
        const first = await store.upsertEmployee(employee({ name: "Asha R" }));
        expect(first.createdAt).toBe(iso());
        const again = await store.upsertEmployee(employee({ name: "Asha Raj", picture: "pic", lastSeenAt: iso(60_000) }));
        expect(again.createdAt).toBe(iso());
        expect(again.name).toBe("Asha Raj");
        expect(again.picture).toBe("pic");
        expect(again.lastSeenAt).toBe(iso(60_000));
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ name: "Asha Raj" });
        expect(await store.getEmployee("nobody@innovinlabs.com")).toBeNull();
      });

      it("defaults to member and grants/revokes roles", async () => {
        const created = await store.upsertEmployee(employee());
        expect(created.role).toBe("member");
        expect(await store.setRole("a@innovinlabs.com", "admin")).toBe(true);
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ role: "admin" });
        expect(await store.setRole("a@innovinlabs.com", "member")).toBe(true);
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ role: "member" });
        expect(await store.setRole("nobody@innovinlabs.com", "admin")).toBe(false);
      });

      // Sign-in runs upsertEmployee on every visit — it must never silently demote an admin.
      it("keeps a granted role when the person signs in again", async () => {
        await store.upsertEmployee(employee());
        await store.setRole("a@innovinlabs.com", "admin");
        const again = await store.upsertEmployee(employee({ name: "Asha Raj", role: "member", lastSeenAt: iso(60_000) }));
        expect(again.role).toBe("admin");
        expect(again.name).toBe("Asha Raj");
      });

      it("stores a joining date, clears it, and reports unknown emails", async () => {
        await store.upsertEmployee(employee());
        expect((await store.getEmployee("a@innovinlabs.com"))?.joinedOn).toBeNull();
        expect(await store.setJoinedOn("a@innovinlabs.com", "2024-06-17")).toBe(true);
        expect(await store.getEmployee("a@innovinlabs.com")).toMatchObject({ joinedOn: "2024-06-17" });
        expect(await store.setJoinedOn("a@innovinlabs.com", null)).toBe(true);
        expect((await store.getEmployee("a@innovinlabs.com"))?.joinedOn).toBeNull();
        expect(await store.setJoinedOn("nobody@innovinlabs.com", "2024-06-17")).toBe(false);
      });

      // Sign-in upserts on every visit; it must not wipe an admin-entered joining date.
      it("keeps the joining date when the person signs in again", async () => {
        await store.upsertEmployee(employee());
        await store.setJoinedOn("a@innovinlabs.com", "2024-06-17");
        const again = await store.upsertEmployee(employee({ lastSeenAt: iso(60_000) }));
        expect(again.joinedOn).toBe("2024-06-17");
      });

      it("stores Zoho leave balances per person per year, upserting and keeping types optional", async () => {
        const row = {
          email: "a@innovinlabs.com",
          year: 2026,
          available: { cl: 3.5, sl: 5, el: 21, fl: 1 },
          asOf: iso(),
          updatedBy: "Asha",
        };
        expect(await store.setLeaveBalance(row)).toMatchObject({ available: { cl: 3.5, el: 21 }, updatedBy: "Asha" });

        // Second write for the same person/year replaces the first.
        await store.setLeaveBalance({ ...row, available: { cl: 2 }, asOf: iso(1000), updatedBy: "Bala" });
        const [stored] = await store.listLeaveBalances(2026);
        expect(stored).toMatchObject({ email: "a@innovinlabs.com", available: { cl: 2 }, updatedBy: "Bala" });
        // Types left out are absent, not zero — an admin can decline to assert a number.
        expect(stored.available.sl).toBeUndefined();
        expect(stored.asOf).toBe(iso(1000));

        await store.setLeaveBalance({ ...row, email: "b@innovinlabs.com", available: { sl: 4 } });
        expect(await store.listLeaveBalances(2026)).toHaveLength(2);
        expect(await store.listLeaveBalances(2027)).toEqual([]);
      });

      it("saves push subscriptions by endpoint, scopes them by email, and prunes them", async () => {
        const sub = (p: Partial<{ endpoint: string; email: string | null }> = {}) => ({
          endpoint: "https://push.example.com/a",
          p256dh: "key",
          auth: "auth",
          email: "a@innovinlabs.com" as string | null,
          createdAt: iso(),
          ...p,
        });
        await store.savePushSubscription(sub());
        // Re-subscribing the same browser refreshes the row rather than duplicating it.
        await store.savePushSubscription(sub({ email: "b@innovinlabs.com" }));
        expect(await store.listPushSubscriptions()).toHaveLength(1);
        expect((await store.listPushSubscriptions())[0].email).toBe("b@innovinlabs.com");

        await store.savePushSubscription(sub({ endpoint: "https://push.example.com/b", email: null }));
        expect(await store.listPushSubscriptions()).toHaveLength(2);
        // An email narrows to that person's devices; no email means a broadcast list.
        expect(await store.listPushSubscriptions("b@innovinlabs.com")).toHaveLength(1);
        expect(await store.listPushSubscriptions("nobody@innovinlabs.com")).toEqual([]);

        expect(await store.deletePushSubscription("https://push.example.com/a")).toBe(true);
        expect(await store.deletePushSubscription("https://push.example.com/a")).toBe(false);
        expect(await store.listPushSubscriptions()).toHaveLength(1);
      });

      it("lists employees sorted by name", async () => {
        await store.upsertEmployee(employee({ email: "z@innovinlabs.com", name: "Zara" }));
        await store.upsertEmployee(employee({ email: "a@innovinlabs.com", name: "Asha" }));
        await store.upsertEmployee(employee({ email: "b@innovinlabs.com", name: "Asha" }));
        const list = await store.listEmployees();
        expect(list.map((e) => e.email)).toEqual(["a@innovinlabs.com", "b@innovinlabs.com", "z@innovinlabs.com"]);
      });
    });

    it("keeps explicit presence consistent across repeat check-ins and reopening", async () => {
      const row = attendance({ declaredMode: "office" });
      await store.checkIn(row);
      const switched = await store.checkIn({ ...row, declaredMode: "remote", checkInAt: iso(5000) });
      expect(switched).toMatchObject({ declaredMode: "remote", checkInAt: row.checkInAt });
      expect(await store.checkIn({ ...row, declaredMode: null })).toMatchObject({ declaredMode: null });
      await store.checkOut(row.email, row.date, iso(6000));
      await store.checkIn({ ...row, declaredMode: null, checkInAt: iso(7000) });
      expect(await store.getAttendance(row.email, row.date)).toMatchObject({ declaredMode: null, checkOutAt: null });
    });

    it("revokes only the signing-out session's push subscriptions", async () => {
      const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/a", p256dh: "key", auth: "auth", email: "a@innovinlabs.com", createdAt: iso(), sessionRef: "session-a", sessionExpiresAt: iso(99999) };
      await store.savePushSubscription(sub);
      await store.savePushSubscription({ ...sub, endpoint: sub.endpoint + "b", sessionRef: "session-b" });
      await store.revokePushSession("session-a");
      expect((await store.listPushSubscriptions()).map(s => s.sessionRef)).toEqual(["session-b"]);
    });

    describe("time away", () => {
      it("commits only one competing leave decision and keeps older pending work actionable", async () => {
        const row = await store.addAway(away());
        await store.addAway(away({ status: "rejected", createdAt: iso(1000) }));
        expect((await store.listPendingAway()).map(r => r.id)).toEqual([row.id]);
        const results = await Promise.all([
          store.setAwayStatus(row.id, "approved", "Admin", iso(5000), "pending"),
          store.setAwayStatus(row.id, "cancelled", null, iso(5000), "pending"),
        ]);
        expect(results.filter(Boolean)).toHaveLength(1);
        expect((await store.getAway(row.id))?.status).toBe(results[0] ? "approved" : "cancelled");
      });

      it("adds and lists newest first across leave and wfh", async () => {
        await store.addAway(away({ type: "wfh", startDate: "2026-10-07", endDate: "2026-10-07", createdAt: iso(0) }));
        await store.addAway(away({ type: "leave", reason: "family trip", createdAt: iso(1000) }));
        const rows = await store.listAway(10);
        expect(rows.map((r) => r.type)).toEqual(["leave", "wfh"]);
        expect(rows[0]).toMatchObject({ status: "pending", reason: "family trip", startDate: "2026-10-01", endDate: "2026-10-02" });
      });

      it("keeps a signed-in employee's RSVP unique across devices and recognizes legacy references", async () => {
        const e = await store.addEvent(event());
        await store.setRsvp(e.id, "device-a", "a@innovinlabs.com", true);
        expect(await store.myRsvpEventIds("account-a", "a@innovinlabs.com")).toContain(e.id);
        await store.setRsvp(e.id, "account-a", "a@innovinlabs.com", true);
        expect((await store.rsvpCounts([e.id]))[e.id]).toBe(1);
        await store.setRsvp(e.id, "another-device", "a@innovinlabs.com", false);
        expect((await store.rsvpCounts([e.id]))[e.id] ?? 0).toBe(0);
      });

      it("updates status and reports unknown ids", async () => {
        const row = await store.addAway(away());
        expect(await store.setAwayStatus(row.id, "approved", "Asha", iso(5000), "pending")).toBe(true);
        expect((await store.listAway(10))[0].status).toBe("approved");
        expect(await store.setAwayStatus("missing", "rejected", null, iso(), "pending")).toBe(false);
      });

      it("keeps the note an admin gives with a rejection", async () => {
        const row = await store.addAway(away());
        expect((await store.getAway(row.id))?.decisionNote ?? "").toBe("");
        expect(await store.setAwayStatus(row.id, "rejected", "Asha", iso(5000), "pending", "Team offsite that week")).toBe(true);
        expect((await store.getAway(row.id))?.decisionNote).toBe("Team offsite that week");
      });

      it("records who decided a request, and leaves it unattributed for passcode admins", async () => {
        const named = await store.addAway(away({ reason: "named" }));
        await store.setAwayStatus(named.id, "approved", "Asha", iso(5000), "pending");
        expect(await store.listAway(10)).toContainEqual(
          expect.objectContaining({ id: named.id, status: "approved", decidedBy: "Asha", decidedAt: iso(5000) }),
        );

        // Break-glass PIN sessions carry no identity, so the decision stays unattributed.
        const anon = await store.addAway(away({ reason: "anon", submitterRef: "ref-9" }));
        await store.setAwayStatus(anon.id, "rejected", null, iso(6000), "pending");
        expect(await store.listAway(10)).toContainEqual(
          expect.objectContaining({ id: anon.id, status: "rejected", decidedBy: null }),
        );
      });

      it("starts requests unattributed", async () => {
        const row = await store.addAway(away());
        expect(row).toMatchObject({ decidedBy: null, decidedAt: null });
      });

      it("round-trips the leave bucket, half-day flag and charged days", async () => {
        const half = await store.addAway(away({ leaveType: "cl", halfDay: true, days: 0.5 }));
        expect(half).toMatchObject({ leaveType: "cl", halfDay: true, days: 0.5 });
        // WFH draws from no balance at all.
        const wfh = await store.addAway(away({ type: "wfh", leaveType: null, halfDay: false, days: 0 }));
        expect(wfh).toMatchObject({ type: "wfh", leaveType: null, days: 0 });
        const stored = await store.listAway(10);
        expect(stored.find((r) => r.id === half.id)).toMatchObject({ leaveType: "cl", days: 0.5 });
        expect(stored.find((r) => r.id === wfh.id)?.leaveType).toBeNull();
      });

      it("keeps each leave type distinct", async () => {
        for (const t of ["cl", "sl", "el", "fl", "ml"] as const) {
          await store.addAway(away({ leaveType: t, days: 1, reason: t }));
        }
        const rows = await store.listAway(10);
        expect(rows.map((r) => r.leaveType).sort()).toEqual(["cl", "el", "fl", "ml", "sl"]);
      });

      it("lists only the device's own requests, newest first, with a limit", async () => {
        await store.addAway(away({ reason: "one", createdAt: iso(0) }));
        await store.addAway(away({ reason: "theirs", submitterRef: "ref-2", createdAt: iso(1000) }));
        await store.addAway(away({ reason: "two", createdAt: iso(2000) }));
        await store.addAway(away({ reason: "three", createdAt: iso(3000) }));
        expect((await store.listAwayByRef("ref-1", 2)).map((r) => r.reason)).toEqual(["three", "two"]);
      });

      it("lists a verified employee's requests across all their devices", async () => {
        await store.addAway(away({ reason: "phone", createdAt: iso(0) }));
        await store.addAway(away({ reason: "laptop", submitterRef: "ref-2", createdAt: iso(1000) }));
        await store.addAway(away({ email: "other@innovinlabs.com", reason: "not mine", createdAt: iso(2000) }));
        expect((await store.listAwayByEmail("a@innovinlabs.com", 10)).map((r) => r.reason)).toEqual(["laptop", "phone"]);
        expect(await store.listAwayByEmail("nobody@innovinlabs.com", 10)).toEqual([]);
      });
    });

    describe("events & RSVPs", () => {
      it("lists only events from `from` onwards, soonest first, with a limit", async () => {
        await store.addEvent(event({ title: "past", startsAt: iso(-86_400_000) }));
        await store.addEvent(event({ title: "later", startsAt: iso(2 * 86_400_000) }));
        await store.addEvent(event({ title: "sooner", startsAt: iso(60_000) }));
        const rows = await store.listEvents(iso(), 10);
        expect(rows.map((e) => e.title)).toEqual(["sooner", "later"]);
        expect(await store.listEvents(iso(), 1)).toHaveLength(1);
      });

      it("deletes an event and its RSVPs", async () => {
        const e = await store.addEvent(event());
        expect(await store.getEvent(e.id)).toMatchObject({ title: "Match screening", category: "sports" });
        expect(await store.getEvent("missing")).toBeNull();
        await store.setRsvp(e.id, "ref-1", null, true);
        expect(await store.deleteEvent(e.id)).toBe(true);
        expect(await store.deleteEvent(e.id)).toBe(false);
        expect(await store.getEvent(e.id)).toBeNull();
        expect(await store.listEvents(iso(-1), 10)).toHaveLength(0);
        expect(await store.listRsvps(e.id)).toHaveLength(0);
      });

      it("tracks one RSVP per device per event, toggled on and off", async () => {
        const e = await store.addEvent(event());
        await store.setRsvp(e.id, "ref-1", "a@innovinlabs.com", true);
        await store.setRsvp(e.id, "ref-2", null, true);
        await store.setRsvp(e.id, "ref-1", "a@innovinlabs.com", true); // repeat = still one row
        let counts = await store.rsvpCounts([e.id]);
        expect(counts[e.id]).toBe(2);
        expect((await store.listRsvps(e.id)).find((r) => r.submitterRef === "ref-1")?.email).toBe("a@innovinlabs.com");
        expect(await store.myRsvpEventIds("ref-1")).toEqual([e.id]);

        await store.setRsvp(e.id, "ref-1", null, false);
        counts = await store.rsvpCounts([e.id]);
        expect(counts[e.id]).toBe(1);
        expect(await store.myRsvpEventIds("ref-1")).toHaveLength(0);
      });

      it("returns zero counts for events with no RSVPs", async () => {
        const e = await store.addEvent(event());
        const counts = await store.rsvpCounts([e.id, "unknown-event"]);
        expect(counts[e.id] ?? 0).toBe(0);
        expect(counts["unknown-event"] ?? 0).toBe(0);
      });
    });

    describe("concurrency", () => {
      it("never loses writes under parallel requests", async () => {
        await Promise.all(Array.from({ length: 25 }, (_, i) => store.addGrievance(grievance({ body: `g${i}` }))));
        expect(await store.listGrievances()).toHaveLength(25);
      });

      it("checks in once even when the same email checks in in parallel", async () => {
        await Promise.all(Array.from({ length: 5 }, () => store.checkIn(attendance())));
        expect(await store.listAttendance("2026-09-23")).toHaveLength(1);
      });
    });

    describe("fix requests", () => {
      const fix = (over: Partial<FixRequestRow> = {}): FixRequestRow => ({ id: uid(), email: "a@innovinlabs.com", date: "2026-09-22", from: null, to: "office", reason: "forgot", status: "pending", note: "", decidedBy: null, decidedAt: null, createdAt: iso(), ...over });
      const decision = (status: "approved" | "declined" | "withdrawn", note = "") => ({ status, note, decidedBy: "admin@innovinlabs.com", decidedAt: iso(5000) });
      it("adds one pending request per person and day", async () => {
        expect(await store.addFixRequest(fix())).not.toBeNull();
        expect(await store.addFixRequest(fix())).toBeNull();
        expect(await store.addFixRequest(fix({ date: "2026-09-21" }))).not.toBeNull();
      });
      it("after a decision the same day can be asked again", async () => {
        const first = fix();
        await store.addFixRequest(first);
        expect(await store.decideFixRequest(first.id, "pending", decision("declined"))).toBe(true);
        expect(await store.addFixRequest(fix())).not.toBeNull();
      });
      it("decides once", async () => {
        const row = fix();
        await store.addFixRequest(row);
        expect(await store.decideFixRequest(row.id, "pending", decision("approved", "ok"))).toBe(true);
        expect(await store.decideFixRequest(row.id, "pending", decision("declined", "no"))).toBe(false);
        expect(await store.getFixRequest(row.id)).toMatchObject({ status: "approved", note: "ok", decidedBy: "admin@innovinlabs.com", decidedAt: iso(5000) });
        expect(await store.getFixRequest("missing")).toBeNull();
      });
      it("lists by email and status, newest first", async () => {
        const a1 = fix({ date: "2026-09-20", createdAt: iso(1000) });
        const a2 = fix({ date: "2026-09-21", createdAt: iso(2000) });
        const b1 = fix({ email: "b@innovinlabs.com", createdAt: iso(3000) });
        for (const r of [a1, a2, b1]) await store.addFixRequest(r);
        await store.decideFixRequest(a1.id, "pending", decision("approved"));
        expect((await store.listFixRequests({})).map((r) => r.id)).toEqual([b1.id, a2.id, a1.id]);
        expect((await store.listFixRequests({ email: "a@innovinlabs.com" })).map((r) => r.id)).toEqual([a2.id, a1.id]);
        expect((await store.listFixRequests({ status: "pending" })).map((r) => r.id)).toEqual([b1.id, a2.id]);
        expect((await store.listFixRequests({ email: "A@innovinlabs.com", status: "approved" })).map((r) => r.id)).toEqual([a1.id]);
      });
    });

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
  });
}
