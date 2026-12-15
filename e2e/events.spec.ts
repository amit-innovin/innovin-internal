import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Events and an Event (canvas: EventsPhone / EventsDesktop, EventPhone / EventDesktop). Who's going
// is public by name (owner decision, 10 Dec); answers are instant with Undo.
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);

async function signedIn(browser: Browser, email: string, next = "/") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, next);
  return { page, close: () => context.close() };
}

async function postEvent(admin: Page, o: { title: string; day?: number; at?: string; ends?: string; category?: string; body?: string; location?: string }) {
  const day = inDays(o.day ?? 2);
  const res = await admin.request.post("/api/events", {
    data: { title: o.title, category: o.category ?? "social", startsAt: `${day}T${o.at ?? "16:30"}`, ...(o.ends ? { endsAt: `${day}T${o.ends}` } : {}), body: o.body ?? "Bring one dish from home.", location: o.location ?? "Big room" },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).event.id as string;
}

test.describe("Event", () => {
  test("shows when, where and who's coming by name; answers move you between the lists, with Undo", async ({ page, browser }) => {
    const admin = await signedIn(browser, ADMIN_EMAIL, "/admin");
    const title = uniqueText("Year-end lunch");
    const id = await postEvent(admin.page, { title, at: "13:00", ends: "14:30", location: "Terrace, 5th floor" });
    const friend = await signedIn(browser, uniqueEmail("priya.raman"));
    expect((await friend.page.request.patch("/api/events", { data: { eventId: id, going: true } })).ok()).toBe(true);
    await friend.close();
    await admin.close();

    await signInEmployee(page, uniqueEmail("event-reader"), `/feed/events/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const where = page.getByRole("region", { name: "When and where" });
    await expect(where).toContainText("1 – 2:30 pm");
    await expect(where).toContainText("Terrace, 5th floor");
    await expect(where).toContainText("Bring one dish from home.");
    await expect(where.getByRole("link", { name: "Add" })).toHaveAttribute("href", /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
    await expect(where.getByRole("link", { name: /Terrace, 5th floor/ })).toHaveAttribute("href", /google\.com\/maps\/search/);

    const who = page.getByRole("region", { name: "Who's coming" });
    await expect(who.getByRole("tab", { name: /1\s*Going/ })).toHaveAttribute("aria-selected", "true");
    await expect(who.getByRole("tabpanel")).toContainText("Priya");

    const ask = page.getByRole("region", { name: "Are you going?" });
    await ask.getByRole("button", { name: "I'm going" }).click();
    await expect(ask.getByRole("button", { name: "You're going" })).toHaveAttribute("aria-pressed", "true");
    await expect(who.getByRole("tab", { name: /2\s*Going/ })).toBeVisible();
    await expect(who.getByRole("tabpanel")).toContainText("(you)");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(ask.getByRole("button", { name: "I'm going" })).toHaveAttribute("aria-pressed", "false");
    await expect(who.getByRole("tab", { name: /1\s*Going/ })).toBeVisible();
    await expect.poll(async () => (await (await page.request.get(`/api/events?event=${id}`)).json())[0].answer).toBeNull();

    await ask.getByRole("button", { name: "Not this time" }).click();
    await expect(ask.getByRole("button", { name: "Not this time" })).toHaveAttribute("aria-pressed", "true");
    await expect(who.getByRole("tab", { name: /Not going/ })).toHaveAttribute("aria-selected", "true");
    await expect(who.getByRole("tabpanel")).toContainText("(you)");
    await page.reload();
    await expect(page.getByRole("region", { name: "Are you going?" }).getByRole("button", { name: "Not this time" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: "Back to events" }).first().click();
    await expect(page).toHaveURL(/\/feed\/events$/);
  });

  test("a cancelled event says so and takes no answers; a removed one points to all events", async ({ page, browser }) => {
    const admin = await signedIn(browser, ADMIN_EMAIL, "/admin");
    const id = await postEvent(admin.page, { title: uniqueText("Quiz night") });
    const row = (await (await admin.page.request.get(`/api/events?event=${id}`)).json())[0];
    expect((await admin.page.request.delete("/api/events", { data: { id, expectedUpdatedAt: row.updatedAt ?? row.createdAt } })).ok()).toBe(true);
    await admin.close();
    await signInEmployee(page, uniqueEmail("event-cancel"), `/feed/events/${id}`);
    await expect(page.getByRole("status").filter({ hasText: "This event was cancelled" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Are you going?" })).toHaveCount(0);
    expect((await page.request.patch("/api/events", { data: { eventId: id, going: true } })).status()).toBe(409);

    await page.goto("/feed/events/not-a-real-event");
    await expect(page.getByRole("heading", { name: "This event isn't here any more" })).toBeVisible();
    await expect(page.getByRole("link", { name: "All events", exact: true })).toHaveAttribute("href", "/feed/events");
  });

  test("an end time must come after the start, within 16 hours", async ({ browser }) => {
    const admin = await signedIn(browser, ADMIN_EMAIL, "/admin");
    const day = inDays(4);
    const post = (endsAt: string) => admin.page.request.post("/api/events", { data: { title: uniqueText("Ends"), category: "social", startsAt: `${day}T10:00`, endsAt, body: "", location: "Big room" } });
    expect((await post(`${day}T09:00`)).status()).toBe(400);
    expect((await post(`${inDays(5)}T10:00`)).status()).toBe(400);
    expect((await post(`${day}T11:15`)).status()).toBe(201);
    await admin.close();
  });
});

test.describe("Events", () => {
  test("lists upcoming events by day; I'm in answers with Undo and warns about an overlap; filters live in the URL", async ({ page, browser }) => {
    const admin = await signedIn(browser, ADMIN_EMAIL, "/admin");
    const tag = Date.now().toString(36);
    const lunch = `Lunch ${tag}`, talk = `Talk ${tag}`, match = `Match ${tag}`;
    await postEvent(admin.page, { title: lunch, day: 6, at: "03:00", ends: "04:30" });
    await postEvent(admin.page, { title: talk, day: 6, at: "04:00", ends: "05:00", category: "learning" });
    await postEvent(admin.page, { title: match, day: 7, at: "03:00", category: "sports" });
    await admin.close();

    await signInEmployee(page, uniqueEmail("events-list"), "/events");
    await expect(page).toHaveURL(/\/feed\/events$/);
    await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
    const row = (t: string) => page.locator("article").filter({ has: page.locator(".ev-what b", { hasText: t }) });
    await expect(row(lunch)).toContainText("1.5 h");
    await expect(row(talk)).toContainText("Learning");

    await row(lunch).getByRole("button", { name: `I'm in for ${lunch}` }).click();
    await expect(row(lunch).getByRole("button", { name: `Going to ${lunch}` })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(`You're going to ${lunch}`)).toBeVisible();
    await row(talk).getByRole("button", { name: `I'm in for ${talk}` }).click();
    await expect(page.getByText(`Going. Heads up, it overlaps ${lunch}`)).toBeVisible();
    await expect(row(talk).getByRole("note")).toContainText(`Overlaps ${lunch}`);
    await page.locator("[data-sonner-toast]").filter({ hasText: "Heads up" }).getByRole("button", { name: "Undo" }).click();
    await expect(row(talk).getByRole("button", { name: `I'm in for ${talk}` })).toBeVisible();
    await expect(row(talk).getByRole("note")).toHaveCount(0);

    const chips = page.getByRole("group", { name: "Show" });
    await chips.getByRole("button", { name: "I'm going" }).click();
    await expect(page).toHaveURL(/show=mine/);
    await expect(row(lunch)).toBeVisible();
    await expect(row(match)).toHaveCount(0);
    await chips.getByRole("button", { name: "Sports" }).click();
    await expect(row(match)).toBeVisible();
    await expect(row(lunch)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Sports" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("tab", { name: "Past" }).click();
    await expect(page).toHaveURL(/when=past/);
    await expect(row(match)).toHaveCount(0);

    await page.getByRole("tab", { name: "Upcoming" }).click();
    await row(lunch).getByRole("link", { name: new RegExp(lunch) }).click();
    await expect(page.getByRole("heading", { level: 1, name: lunch })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Also on|^Also tomorrow|^Also today/ })).toContainText(`${talk}`);
    await expect(page.getByRole("region", { name: /^Also/ })).toContainText("overlaps this by 30 min");
  });

  test("phones get a week strip; desktops a week calendar beside the agenda", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("events-layout"), "/feed/events");
    await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
    if (isMobile(page)) {
      await expect(page.getByRole("group", { name: "This week" })).toBeVisible();
      await expect(page.getByRole("complementary", { name: "Week calendar" })).toBeHidden();
    } else {
      const cal = page.getByRole("complementary", { name: "Week calendar" });
      await expect(cal).toBeVisible();
      await expect(cal.getByRole("button", { name: "Previous week" })).toBeDisabled();
      await cal.getByRole("button", { name: "Next week" }).click();
      await expect(cal).toContainText("Next week");
      await expect(page.getByRole("group", { name: "This week" })).toBeHidden();
    }
  });

  test("the Feed shows how many are going and links to all events", async ({ page, browser }) => {
    const admin = await signedIn(browser, ADMIN_EMAIL, "/admin");
    const title = uniqueText("Carrom finals");
    const id = await postEvent(admin.page, { title, day: 1 });
    expect((await admin.page.request.patch("/api/events", { data: { eventId: id, going: true } })).ok()).toBe(true);
    await admin.close();
    await signInEmployee(page, uniqueEmail("events-feed"), "/feed?filter=event");
    const feed = await (await page.request.get("/api/feed")).json();
    expect(feed.posts.find((p: { id: string }) => p.id === id).going).toBe(1);
    await expect(page.getByRole("link", { name: "All events ›" }).first()).toHaveAttribute("href", "/feed/events");
  });
});
