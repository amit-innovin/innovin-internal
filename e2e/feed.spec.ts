import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee, isMobile } from "./fixtures";

// The Feed (design artifact: FeedPhone / FeedDesktop).
// Every test starts by marking everything seen, then seeds its own posts, so other tests' posts
// never land in the stack under test.

async function person(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, "/");
  return { page, close: () => context.close() };
}
const seenNow = (page: Page) => page.request.post("/api/feed/seen", { data: { at: new Date().toISOString() } });
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
const tomorrowAt = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);

async function seed(browser: Browser) {
  const author = await person(browser, uniqueEmail("feedauthor"));
  const admin = await person(browser, ADMIN_EMAIL);
  const kudos = uniqueText("Thanks for the demo");
  const question = uniqueText("Lunch?");
  const event = uniqueText("Potluck");
  expect((await author.page.request.post("/api/notices", { data: { kind: "kudos", toEmail: ADMIN_EMAIL, body: kudos } })).status()).toBe(201);
  expect((await author.page.request.post("/api/notices", { data: { kind: "poll", title: question, options: ["Biryani", "Pizza"], closesOn: inDays(3) } })).status()).toBe(201);
  expect((await admin.page.request.post("/api/events", { data: { title: event, category: "social", startsAt: tomorrowAt(), body: "", location: "Terrace" } })).status()).toBe(201);
  await author.close();
  await admin.close();
  return { kudos, question, event };
}

test.describe("Feed", () => {
  test("new posts come one at a time, oldest first, then you're caught up", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedreader"), "/");
    await seenNow(page);
    const { question, event } = await seed(browser);
    await page.goto("/feed");
    await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
    const next = page.getByRole("button", { name: /^Next/ });
    await expect(page.getByText("1 of 3 new since yesterday")).toBeVisible();
    await expect(page.getByText("3 left")).toBeVisible();
    await next.click();
    await expect(page.getByText("2 of 3 new since yesterday")).toBeVisible();
    await page.getByRole("button", { name: /Back$/ }).click();
    await expect(page.getByText("1 of 3 new since yesterday")).toBeVisible();
    await next.click();
    // The poll: results stay hidden until you vote, and the vote can be undone.
    const stack = page.getByRole("region", { name: "New posts" });
    await expect(stack).toContainText(question);
    await expect(stack).toContainText("Results show after you vote");
    await stack.getByRole("button", { name: "Biryani" }).click();
    await expect(stack).toContainText("100%");
    await expect(page.getByText("Voted Biryani")).toBeVisible();
    await expect(page.getByText("2 of 3 new since yesterday")).toBeVisible();
    await next.click();
    // The event: answering it doesn't move the stack, and its going count counts you (public: owner decision, 10 Dec).
    await expect(stack).toContainText(event);
    await stack.getByRole("button", { name: "I'm in" }).click();
    await expect(stack.getByRole("button", { name: "Going" })).toBeVisible();
    await expect(stack).toContainText(/\d+ going/);
    await expect(page.getByText("3 of 3 new since yesterday")).toBeVisible();
    await page.screenshot({ path: `output/playwright/m3-feed-${test.info().project.name}.png`, fullPage: true });
    await next.click();
    await expect(page.getByRole("heading", { name: "You're all caught up" })).toBeVisible();
    await expect.poll(async () => (await (await page.request.get("/api/feed")).json()).newIds.length).toBe(0);
    await page.reload();
    await expect(page.getByText("Nothing new since yesterday")).toBeVisible();
    await expect(page.getByRole("heading", { name: "You're all caught up" })).toBeVisible();
  });

  test("on a laptop the stack takes the arrow keys, and a post picked from All posts opens beside the list", async ({ page, browser }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1100, "laptop layout");
    await signInEmployee(page, uniqueEmail("feedwide"), "/");
    await seenNow(page);
    const { event } = await seed(browser);
    await page.goto("/feed?filter=event");
    await expect(page.getByText("1 of 3 new since yesterday")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("2 of 3 new since yesterday")).toBeVisible();
    await page.getByRole("button", { name: "Post 1 of 3" }).click();
    await expect(page.getByText("1 of 3 new since yesterday")).toBeVisible();
    const all = page.getByRole("region", { name: /^All posts/ });
    await all.getByRole("button", { name: new RegExp(event) }).click();
    const pane = page.getByRole("complementary", { name: "Post" });
    await expect(pane.locator("article")).toContainText(event);
    await pane.getByRole("button", { name: "Back to new posts" }).click();
    await expect(page.getByRole("region", { name: "New posts" })).toBeVisible();
  });

  test("kind filters live in the URL, and the links that use them land filtered", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedfilter"), "/");
    const { event } = await seed(browser);
    await page.goto("/feed?filter=event");
    const chips = page.getByRole("group", { name: "Filter by kind" });
    await expect(chips.getByRole("button", { name: "Events" })).toHaveAttribute("aria-pressed", "true");
    const all = page.getByRole("region", { name: /^All posts/ });
    await expect(all.getByRole("button", { name: new RegExp(event) })).toBeVisible();
    await expect(all.getByRole("button", { name: /Kudos ·/ })).toHaveCount(0);
    await chips.getByRole("button", { name: "Kudos" }).click();
    await expect(page).toHaveURL(/\/feed\?filter=kudos$/);
    await expect(all.getByRole("button", { name: new RegExp(event) })).toHaveCount(0);
    await expect(all.getByRole("button", { name: /Kudos ·/ }).first()).toBeVisible();
    await chips.getByRole("button", { name: "All" }).click();
    await expect(page).toHaveURL(/\/feed$/);
    // The filter only narrows the list: the rest of the Feed stays.
    await expect(page.getByRole("region", { name: /^Waiting on you/ })).toBeVisible();
  });

  test("a poll can have up to six options, and two the same can't be posted", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("feedpoll"), "/");
    await seenNow(page);
    await page.goto("/feed");
    await page.getByRole("button", { name: "Post" }).first().click();
    const sheet = page.getByRole("dialog", { name: "New post" });
    await sheet.getByRole("button", { name: /^Poll/ }).click();
    const question = uniqueText("Snack for Friday?");
    await sheet.getByRole("textbox", { name: "Your question" }).fill(question);
    const add = sheet.getByRole("button", { name: "Add option" });
    for (let i = 0; i < 4; i++) await add.click();
    await expect(add).toHaveCount(0);
    const names = ["Samosa", "Puffs", "Chips", "Fruit", "Biscuits", "samosa"];
    for (let i = 0; i < 6; i++) await sheet.getByRole("textbox", { name: `Option ${i + 1}` }).fill(names[i]);
    await expect(sheet.getByRole("alert")).toHaveText("Two options are the same.");
    await expect(sheet.getByRole("button", { name: "Post" })).toBeDisabled();
    await sheet.getByRole("button", { name: "Remove option 6" }).click();
    await expect(sheet.getByRole("button", { name: "Post" })).toBeEnabled();
    await sheet.getByRole("button", { name: "Post" }).click();
    await expect(sheet).toHaveCount(0);
    const posts = (await (await page.request.get("/api/feed")).json()).posts as { type: string; question?: string; options?: { label: string }[] }[];
    expect(posts.find((p) => p.type === "poll" && p.question === question)?.options?.map((o) => o.label)).toEqual(names.slice(0, 5));
  });

  test("Waiting on you lists an event you haven't answered, and it stays put once answered", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedopen"), "/");
    const { event } = await seed(browser);
    await seenNow(page);
    await page.goto("/feed");
    const open = page.getByRole("region", { name: /^Waiting on you/ });
    const row = open.locator(".fd-wait-row").filter({ hasText: event });
    await expect(row).toBeVisible();
    await expect(open).toContainText(/\d+ to answer/);
    await row.getByRole("button", { name: "I'm in" }).click();
    await expect(row.getByRole("button", { name: "Going" })).toBeVisible();
    await expect(page.getByText("You're going")).toBeVisible();
    await expect(open.getByRole("link", { name: "All events ›" })).toHaveAttribute("href", "/feed/events");
  });

  test("the composer posts kudos, hands Feedback to its board, and lists the kudos under All posts", async ({ page, browser }) => {
    const friendPrefix = `kf${Date.now().toString(36)}`;
    const friend = await person(browser, uniqueEmail(friendPrefix));
    await friend.close();
    await signInEmployee(page, uniqueEmail("feedposter"), "/");
    await seenNow(page);
    await page.goto("/feed");
    await page.getByRole("button", { name: "Post" }).first().click();
    const sheet = page.getByRole("dialog", { name: "New post" });
    await expect(sheet).toContainText("Events and announcements are posted by admins.");
    await sheet.getByRole("button", { name: /^Feedback/ }).click();
    await expect(sheet.getByRole("heading", { name: "Feedback has its own board" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Open Feedback" })).toHaveAttribute("href", "/feedback");
    await page.screenshot({ path: `output/playwright/m3-feed-feedback-handoff-${test.info().project.name}.png` });
    if (test.info().project.name === "desktop") {
      await sheet.getByRole("button", { name: "Back" }).click();
    } else {
      // The phone hand-off has no Back (as drawn): close the sheet and open the picker again.
      await expect(sheet.getByRole("button", { name: "Back" })).toBeHidden();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Post" }).first().click();
    }
    await sheet.getByRole("button", { name: /^Kudos/ }).click();
    const name = friendPrefix.replace(/^./, (c) => c.toUpperCase());
    await sheet.getByRole("textbox", { name: "Search people" }).fill(name);
    await sheet.getByRole("button", { name }).click();
    await expect(sheet.getByRole("button", { name: "Post" })).toBeDisabled();
    await sheet.getByRole("textbox", { name: "What did they do?" }).fill("Fixed the printer");
    await sheet.getByRole("button", { name: "Post" }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole("group", { name: "Filter by kind" }).getByRole("button", { name: "Kudos" }).click();
    await expect(page.getByRole("region", { name: /^All posts/ })).toContainText(`You gave kudos to ${name}`);
  });
});

test.describe("Important announcements and the Feed badge", () => {
  test("an important announcement shows once on any page and never again after Got it", async ({ page, browser }) => {
    const admin = await person(browser, ADMIN_EMAIL);
    const title = uniqueText("Office closed");
    expect((await admin.page.request.post("/api/announcements", { form: { title, body: "Building maintenance.", important: "on", pinnedUntil: inDays(3) }, maxRedirects: 0 })).status()).toBe(303);
    const id = (await (await admin.page.request.get("/api/announcements")).json()).find((a: { title: string }) => a.title === title).id;
    try {
      await signInEmployee(page, uniqueEmail("feedimportant"), "/days");
      // Acknowledge any older important announcement other tests left pinned, so ours is next.
      for (let i = 0; i < 5; i++) {
        const next = (await (await page.request.get("/api/announcements/important")).json()).announcement;
        if (!next || next.id === id) break;
        await page.request.post("/api/announcements/ack", { data: { id: next.id } });
      }
      await page.reload();
      const sheet = page.getByRole("dialog", { name: "Important announcement" });
      await expect(sheet).toContainText(title);
      await expect(sheet).toContainText("Building maintenance.");
      await sheet.getByRole("button", { name: "Got it" }).click();
      await expect(sheet).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Important announcement" })).toHaveCount(0);
    } finally {
      await admin.page.request.post("/api/announcements", { form: { _action: "delete", id }, maxRedirects: 0 });
      await admin.close();
    }
  });

  test("the Feed nav item shows how many posts are new", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedbadge"), "/");
    await seenNow(page);
    await seed(browser);
    await page.goto("/days");
    await expect(page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /Feed.*3 new/ })).toBeVisible();
  });
});

test.describe("Feed freshness", () => {
  const feedLink = (page: Page) => page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /^Feed/ });

  test("a post made after you opened the app is in the stack when you go to Feed", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedfresh"), "/");
    await seenNow(page);
    await page.goto("/days");
    await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
    const { kudos } = await seed(browser);
    await feedLink(page).click();
    await expect(page).toHaveURL(/\/feed$/);
    // Oldest first: the kudos is the first card.
    await expect(page.getByRole("region", { name: "New posts" })).toContainText(kudos);
  });

  test("posts you've read aren't new again when you come back", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("feedback-again"), "/");
    await seenNow(page);
    await seed(browser);
    await page.goto("/feed");
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: /^Next/ }).click();
    await expect(page.getByRole("heading", { name: "You're all caught up" })).toBeVisible();
    await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /^Days/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
    await expect(feedLink(page)).not.toHaveAccessibleName(/new/);
    await feedLink(page).click();
    await expect(page.getByText("Nothing new since yesterday")).toBeVisible();
  });
});

test.describe("Reporting a post", () => {
  test("someone else's post can be reported quietly, once", async ({ page, browser }) => {
    const authorContext = await browser.newContext();
    const author = await authorContext.newPage();
    await signInEmployee(author, uniqueEmail("feed-reported"), "/");
    const body = uniqueText("A quote to report");
    expect((await author.request.post("/api/notices", { data: { kind: "quote", body, title: "", attribution: "", color: "purple", anonymous: false } })).status()).toBe(201);
    await authorContext.close();
    await signInEmployee(page, uniqueEmail("feed-reporter"), "/");
    // Seen up to now, so the post is only in All posts (Posts narrows the list to quotes).
    await seenNow(page);
    await page.goto("/feed?filter=post");
    await page.getByRole("region", { name: /^All posts/ }).getByRole("button", { name: new RegExp(body.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
    const target = page.locator("article").filter({ hasText: body }).filter({ visible: true }).first();
    await target.getByRole("button", { name: "More options for this post" }).click();
    await target.getByRole("menuitem", { name: "Report" }).click();
    await target.getByRole("button", { name: "Report post" }).click();
    await expect(page.getByText("Reported. An admin will take a look.")).toBeVisible();
    await expect(target.getByText("Reported", { exact: true })).toBeVisible();
  });
});

test.describe("Birthdays", () => {
  const todayMMDD = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(5, 10);
  // A name nobody else in the shared test database has, so the card can be found among others.
  const birthdayPerson = () => { const tag = `Bday${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`; return { email: `${tag.toLowerCase()}@innovinlabs.com`, name: tag }; };

  test("a birthday today is pinned at the top all day, and a wish turns into Wish sent", async ({ page, browser }) => {
    const b = birthdayPerson();
    const them = await person(browser, b.email);
    const admin = await person(browser, ADMIN_EMAIL);
    expect((await admin.page.request.patch("/api/people", { data: { email: b.email, birthday: todayMMDD() } })).status()).toBe(200);
    await admin.close();

    await signInEmployee(page, uniqueEmail("wisher"), "/");
    await seenNow(page);
    await page.goto("/feed");
    const card = page.getByRole("article", { name: `Happy birthday, ${b.name}` });
    await expect(card).toBeVisible();
    // Still there once you've caught up: it isn't part of the catch-up stack.
    await page.reload();
    await expect(card).toBeVisible();
    await expect(card).toContainText("Today");
    await page.screenshot({ path: `output/playwright/m3-feed-celebrations-${test.info().project.name}.png` });
    await card.getByRole("button", { name: `Send a wish: ${b.name}` }).click();
    const composer = page.getByRole("dialog", { name: "Send a wish" });
    const text = `Happy birthday ${b.name}!`;
    await composer.getByLabel("Your message").fill(text);
    await composer.getByRole("button", { name: "Send" }).click();
    // Held: the card flips at once and the wish goes when the Undo toast runs out.
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByText("Wish sent")).toBeVisible();
    await expect(page.getByText(`Wish to ${b.name} sends when this closes`)).toBeVisible();
    await expect.poll(async () => ((await (await page.request.get("/api/feed")).json()).celebrations as { email: string; wished: boolean }[])
      .find((c) => c.email === b.email)?.wished, { timeout: 15_000 }).toBe(true);
    // A wish is private: it isn't a post on anyone's Feed.
    await page.reload();
    await expect(page.getByText(text)).toHaveCount(0);

    // A second wish from the same person the same day is refused; it's already sent.
    const again = await page.request.post("/api/notices", { data: { kind: "kudos", toEmail: b.email, body: "Again", occasion: "birthday" } });
    expect(again.status()).toBe(409);
    // A wish for an occasion they don't have today is refused.
    expect((await page.request.post("/api/notices", { data: { kind: "kudos", toEmail: b.email, body: "Hi", occasion: "anniversary" } })).status()).toBe(400);

    // Another colleague wishes them too: the birthday person gets one grouped notification.
    const other = await person(browser, uniqueEmail("wisher2"));
    expect((await other.page.request.post("/api/notices", { data: { kind: "kudos", toEmail: b.email, body: "Cake later?", occasion: "birthday" } })).status()).toBe(201);
    await other.close();
    await them.page.goto("/notifications");
    const row = them.page.locator(".nt-row").filter({ hasText: /and .* wished you a happy birthday/ });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "Read all 2" }).click();
    // Phones read them in a sheet; from 1100px they open in the pane beside the list.
    const sheet = isMobile(them.page)
      ? them.page.getByRole("dialog", { name: /wished you a happy birthday/ })
      : them.page.getByRole("complementary", { name: "Notification" });
    await expect(sheet.getByText(text)).toBeVisible();
    await expect(sheet.getByText("Cake later?")).toBeVisible();
    await them.close();
  });

  test("someone who hid their birthday gets no card", async ({ page, browser }) => {
    const b = birthdayPerson();
    const them = await person(browser, b.email);
    expect((await them.page.request.patch("/api/account", { data: { hideBirthday: true } })).status()).toBe(200);
    await them.close();
    const admin = await person(browser, ADMIN_EMAIL);
    expect((await admin.page.request.patch("/api/people", { data: { email: b.email, birthday: todayMMDD() } })).status()).toBe(200);
    await admin.close();

    await signInEmployee(page, uniqueEmail("nowish"), "/");
    await page.goto("/feed");
    await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
    await expect(page.getByText(b.name)).toHaveCount(0);
  });
});

