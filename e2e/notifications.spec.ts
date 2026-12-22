import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Canvas: NotificationsPhone / NotificationsDesktop. On a phone a row that only points somewhere is a
// link; from 1100px a row is picked and its details open in the pane, whose button goes there.
async function openRow(page: Page, text: string | RegExp, go: string | RegExp) {
  if (isMobile(page)) return page.getByRole("link").filter({ hasText: text }).click();
  await page.getByRole("button", { name: text }).first().click();
  await page.getByRole("complementary", { name: "Notification" }).getByRole("link", { name: go }).click();
}
const row = (page: Page, text: string | RegExp) => page.locator(".nt-row").filter({ hasText: text });

async function inOffice(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(name);
  await signInOffice(page, email);
  expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
  return { page, email, close: () => context.close() };
}

test.describe("Notifications", () => {
  test("a kudos to you shows up, links to the Feed, and opening the page marks it read", async ({ page, browser }) => {
    const me = uniqueEmail("notif-kudos");
    await signInEmployee(page, me, "/");
    const giverContext = await browser.newContext();
    const giver = await giverContext.newPage();
    await signInEmployee(giver, uniqueEmail("notif-giver"), "/");
    expect((await giver.request.post("/api/notices", { data: { kind: "kudos", toEmail: me, body: "Thanks for covering" } })).status()).toBe(201);
    await giverContext.close();
    expect((await (await page.request.get("/api/notifications")).json()).unread).toBeGreaterThan(0);
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
    await expect(row(page, "Notif-giver gave you kudos")).toBeVisible();
    // What was new is marked when you arrive, then fades to read.
    await expect(page.getByText(/^\d+ new$/)).toBeVisible();
    await expect(page.getByText("All read")).toBeVisible({ timeout: 6000 });
    await expect.poll(async () => (await (await page.request.get("/api/notifications")).json()).unread).toBe(0);
    await openRow(page, "Notif-giver gave you kudos", "See it on the Feed");
    await expect(page).toHaveURL(/\/feed$/);
  });

  test("the tea reminder shows while the round is open and you haven't answered", async ({ page, browser }) => {
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await signInEmployee(admin, ADMIN_EMAIL, "/");
    const times = (t: object) => admin.request.patch("/api/admin/snack-times", { data: { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "12:00", ...t } });
    try {
      expect((await times({ amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58" })).status()).toBe(200);
      await signInOffice(page, uniqueEmail("notif-tea"));
      await page.goto("/notifications");
      const tea = row(page, /^Tea round closes at/);
      await tea.getByRole("button", { name: "Yes, tea" }).click();
      await expect(tea).toContainText(/You're on the .+ list\./);
      await expect(tea.getByRole("button", { name: "Skip" })).toHaveCount(0);
      await expect.poll(async () => (await (await page.request.get("/api/tea")).json()).mine).toBe(true);
      // Undo takes the answer back, and the choice is offered again.
      await page.locator("[data-sonner-toast]").filter({ hasText: /on the .+ list/ }).getByRole("button", { name: "Undo" }).click();
      await expect(tea.getByRole("button", { name: "Yes, tea" })).toBeVisible();
      await tea.getByRole("button", { name: "Skip" }).click();
      await expect(tea).toContainText("Skipping this round.");
      await page.reload();
      await expect(row(page, /^Tea round closes at/)).toContainText("Skipping this round.");
    } finally {
      await times({});
      await adminContext.close();
    }
  });

  test("new events and announcements stay on the Feed; a change to an event you're going to rings the bell", async ({ page, browser }) => {
    const title = uniqueText("Town hall");
    const notice = uniqueText("Lift maintenance");
    const admin = await browser.newContext();
    const a = await admin.newPage();
    await signInEmployee(a, ADMIN_EMAIL, "/admin");
    const soon = new Date(Date.now() + 5.5 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
    const res = await a.request.post("/api/events", { data: { title, category: "company", startsAt: `${soon}T09:00`, body: "", location: "Big room" } });
    expect(res.status()).toBe(201);
    const event = (await res.json()).event as { id: string };
    const row = (await (await a.request.get(`/api/events?event=${event.id}`)).json())[0] as { createdAt: string; updatedAt?: string | null };
    expect((await a.request.post("/api/announcements", { form: { title: notice }, maxRedirects: 0 })).status()).toBe(303);
    try {
      await signInEmployee(page, undefined, "/notifications");
      await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
      await expect(page.getByRole("link").filter({ hasText: title })).toHaveCount(0);
      await expect(page.getByRole("link").filter({ hasText: notice })).toHaveCount(0);

      expect((await page.request.patch("/api/events", { data: { eventId: event.id, going: true } })).ok()).toBe(true);
      const moved = await a.request.patch("/api/events", { data: { action: "update", id: event.id, expectedUpdatedAt: row.updatedAt ?? row.createdAt, title, category: "company", startsAt: `${soon}T10:00`, body: "", location: "Terrace" } });
      expect(moved.ok()).toBe(true);
      // Clear any announcement pop-up (ours included) so it doesn't cover the list.
      for (let i = 0; i < 10; i++) {
        const next = (await (await page.request.get("/api/announcements/important")).json()).announcement;
        if (!next) break;
        await page.request.post("/api/announcements/ack", { data: { id: next.id } });
      }
      await page.reload();
      await openRow(page, `Updated: ${title}`, "Open event");
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    } finally {
      await a.request.post("/api/events", { data: { action: "delete", id: event.id } });
      const mine = (await (await a.request.get("/api/announcements")).json()).find((x: { title: string }) => x.title === notice);
      if (mine) await a.request.post("/api/announcements", { form: { _action: "delete", id: mine.id }, maxRedirects: 0 });
      await admin.close();
    }
  });

  test("an admin marking your Wi-Fi report fixed rings your bell and links to Office Wi-Fi", async ({ page, browser }) => {
    await signInOffice(page, uniqueEmail("notif-wifi"));
    const sent = await page.request.post("/api/wifi", { data: { quality: "poor", area: "Pantry", issue: "Keeps dropping" } });
    expect(sent.status()).toBe(200);
    const { id } = await sent.json();
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await signInEmployee(admin, ADMIN_EMAIL, "/admin");
    expect((await admin.request.patch("/api/admin/wifi", { data: { ids: [id], status: "fixed", note: "New access point by the pantry" } })).status()).toBe(200);
    await adminContext.close();
    await page.goto("/notifications");
    await expect(row(page, "Your Wi-Fi report was marked fixed")).toBeVisible();
    await openRow(page, "Your Wi-Fi report was marked fixed", "Open Wi-Fi");
    await expect(page).toHaveURL(/\/wifi$/);
  });

  test("answer an admin's Wi-Fi follow-up from the bell: held with Undo, then it reaches the report", async ({ page, browser }) => {
    await signInOffice(page, uniqueEmail("notif-wifi-reply"));
    const { id } = await (await page.request.post("/api/wifi", { data: { quality: "poor", area: "Pantry", issue: "Slow speed" } })).json();
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await signInEmployee(admin, ADMIN_EMAIL, "/admin");
    expect((await admin.request.patch("/api/admin/wifi", { data: { id, followUp: "Is it still slow for you?" } })).status()).toBe(200);
    await adminContext.close();
    const reply = async () => ((await (await page.request.get("/api/wifi?mine=1")).json()) as { id: string; reply: string | null }[]).find((r) => r.id === id)?.reply;

    await page.goto("/notifications");
    const fu = row(page, "about your Wi-Fi report");
    await fu.getByRole("button", { name: "Better now" }).click();
    await expect(fu).toContainText("You said it's better now.");
    await page.locator("[data-sonner-toast]").filter({ hasText: "Telling them it's better now" }).getByRole("button", { name: "Undo" }).click();
    await expect(fu.getByRole("button", { name: "Still slow" })).toBeVisible();
    expect(await reply()).toBeNull();

    await fu.getByRole("button", { name: "Still slow" }).click();
    await expect.poll(reply, { timeout: 10_000 }).toBe("still");
    await page.reload();
    await expect(row(page, "about your Wi-Fi report")).toContainText("You said it's still slow.");
    // Answered, it opens Office Wi-Fi again on a phone, as it did before it could be answered.
    if (isMobile(page)) await expect(page.getByRole("link").filter({ hasText: "You said it's still slow." })).toHaveAttribute("href", /\/wifi$/);
  });

  test("filters live in the address: kudos is For you, not an Update", async ({ page, browser }) => {
    const me = uniqueEmail("notif-filter");
    await signInEmployee(page, me, "/");
    const giver = await browser.newContext();
    const g = await giver.newPage();
    await signInEmployee(g, uniqueEmail("filter-giver"), "/");
    expect((await g.request.post("/api/notices", { data: { kind: "kudos", toEmail: me, body: "Great demo" } })).status()).toBe(201);
    await giver.close();
    await page.goto("/notifications");
    const show = page.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: "Updates" }).click();
    await expect(page).toHaveURL(/filter=updates/);
    await expect(row(page, "gave you kudos")).toHaveCount(0);
    await show.getByRole("button", { name: "For you" }).click();
    await expect(page).toHaveURL(/filter=you/);
    await expect(row(page, "gave you kudos")).toBeVisible();
    await page.reload();
    await expect(show.getByRole("button", { name: "For you" })).toHaveAttribute("aria-pressed", "true");
  });

  test("wave back from the bell: held with Undo, then sent once", async ({ page, browser }) => {
    const friend = await inOffice(browser, "waver");
    await signInOffice(page, uniqueEmail("wave-back"));
    expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
    const me = (await (await page.request.get("/api/account")).json()).email as string;
    expect((await friend.page.request.post("/api/hi", { data: { to: me, kind: "wave" } })).status()).toBe(200);

    await page.goto("/notifications");
    const wave = row(page, /waved/);
    await wave.getByRole("button", { name: "Wave back" }).click();
    await expect(wave).toContainText("You waved back.");
    // Undo inside the hold sends nothing and offers it again.
    await page.locator("[data-sonner-toast]").filter({ hasText: "You waved back" }).getByRole("button", { name: "Undo" }).click();
    await expect(wave.getByRole("button", { name: "Wave back" })).toBeVisible();
    const theirs = async () => ((await (await friend.page.request.get("/api/notifications")).json()).items as { kind: string; title: string }[]).filter((i) => i.kind === "hi" && /waved/.test(i.title));
    expect(await theirs()).toHaveLength(0);

    await wave.getByRole("button", { name: "Wave back" }).click();
    await expect.poll(async () => (await theirs()).length, { timeout: 10_000 }).toBe(1);
    await page.reload();
    await expect(row(page, /waved/)).toContainText("You waved back.");
    await friend.close();
  });

  test("an invite is answered in place; the answer is held, then sent", async ({ page, browser }) => {
    const friend = await inOffice(browser, "inviter");
    await signInOffice(page, uniqueEmail("invitee"));
    expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
    const me = (await (await page.request.get("/api/account")).json()).email as string;
    const sent = await friend.page.request.post("/api/hi", { data: { to: me, kind: "chai", time: "now" } });
    expect(sent.status()).toBe(200);
    const id = (await sent.json()).id as string;

    await page.goto("/notifications");
    const invite = row(page, /chai break now\?/);
    await invite.getByRole("button", { name: "I'm in" }).click();
    await expect(invite).toContainText(/You said yes\. .+ can see it\./);
    await expect.poll(async () => ((await (await friend.page.request.get("/api/notifications")).json()).items as { id: string }[]).some((i) => i.id === `hi-reply-${id}`), { timeout: 10_000 }).toBe(true);
    await friend.close();
  });

  test("from 1100px the picked notification opens beside the list, with its facts", async ({ page, browser }) => {
    test.skip(isMobile(page), "the pane is the wide layout");
    const me = uniqueEmail("notif-pane");
    await signInEmployee(page, me, "/");
    const giver = await browser.newContext();
    const g = await giver.newPage();
    await signInEmployee(g, uniqueEmail("pane-giver"), "/");
    expect((await g.request.post("/api/notices", { data: { kind: "kudos", toEmail: me, body: "You unblocked the release" } })).status()).toBe(201);
    await giver.close();
    await page.goto("/notifications");
    await page.getByRole("button", { name: /gave you kudos/ }).click();
    const pane = page.getByRole("complementary", { name: "Notification" });
    await expect(pane).toContainText("Kudos · Today");
    await expect(pane).toContainText("\u201cYou unblocked the release\u201d");
    await expect(pane.getByRole("definition")).toContainText("Pane-giver");
    await expect(page.getByText("j / k to move · Enter to open")).toBeVisible();
  });

  test("a leave decision notifies the person who asked", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("leave-note"), "/");
    const day = new Date(Date.now() + 5.5 * 3600_000 + 7 * 86_400_000);
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    const req = await (await page.request.post("/api/away", { data: { type: "leave", leaveType: "cl", startDate: date, endDate: date, reason: uniqueText("dentist") } })).json();
    const admin = await browser.newContext();
    const a = await admin.newPage();
    await signInEmployee(a, ADMIN_EMAIL, "/admin");
    expect((await a.request.patch("/api/away", { data: { id: req.id, status: "approved" } })).status()).toBe(200);
    await admin.close();
    await page.goto("/notifications");
    await expect(row(page, /leave approved/i)).toBeVisible();
  });

  test("Speak up updates reach only the device that sent the message", async ({ page, browser }) => {
    const text = uniqueText("Chair is broken");
    const sent = await page.request.post("/api/grievances", { data: { body: text, topic: "Facilities" } });
    expect(sent.ok()).toBe(true);
    const id = (await sent.json()).id;
    const admin = await browser.newContext();
    const a = await admin.newPage();
    await signInEmployee(a, ADMIN_EMAIL, "/admin");
    expect((await a.request.patch("/api/grievances", { data: { id, status: "resolved" } })).ok()).toBe(true);
    await admin.close();

    // The sending device holds the message's id in its own cookie, so it sees the update.
    const mine = await (await page.request.get("/api/notifications")).json();
    expect(JSON.stringify(mine)).not.toContain("submitterRef");
    expect(mine.items.some((i: { kind: string }) => i.kind === "grievance")).toBe(true);
    // Another device holds no ids, so it gets no Speak up items at all.
    const other = await browser.newContext();
    const feed = await (await other.request.get("http://localhost:3210/api/notifications")).json();
    expect((feed.items ?? []).some((i: { kind: string }) => i.kind === "grievance")).toBe(false);
    await other.close();
  });

  test("push exposes only the public key, requires auth for writes, and rejects junk subscriptions", async ({ page }) => {
    const config = await (await page.request.get("/api/push")).json();
    expect(config).toHaveProperty("enabled");
    // The private key must never be served.
    expect(JSON.stringify(config)).not.toContain("PRIVATE");
    expect(Object.keys(config).sort()).toEqual(["enabled", "publicKey"]);

    expect((await page.request.post("/api/push", { data: { endpoint: "https://push.example.com/x" } })).status()).toBe(401);
    expect((await page.request.delete("/api/push", { data: { endpoint: "https://push.example.com/x" } })).status()).toBe(401);

    await signInEmployee(page, undefined, "/");

    if (config.enabled) {
      const bad = await page.request.post("/api/push", { data: { endpoint: "javascript:alert(1)", keys: { p256dh: "x", auth: "y" } } });
      expect(bad.status()).toBe(400);
      for (const endpoint of ["https://127.0.0.1/private", "https://internal.example/private", "https://fcm.googleapis.com.evil.example/token"]) {
        expect((await page.request.post("/api/push", { data: { endpoint, keys: { p256dh: "x", auth: "y" } } })).status()).toBe(400);
      }
      const missing = await page.request.post("/api/push", { data: { endpoint: "https://push.example.com/x" } });
      expect(missing.status()).toBe(400);
    }
  });
});
