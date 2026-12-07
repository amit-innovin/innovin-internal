import { expect, test, uniqueEmail, signInEmployee, signInOffice } from "./fixtures";

// Today (design: https://claude.ai/artifact/1cR9t8dgrFiqAPsFeV1kPo): Apple Health-style summary in Material 3.
// Check-in is verified by location only; the office network is not proof.
test.describe("Home", () => {
  test("who's around: members see who's in the office, remote or on leave, by first name only", async ({ page, browser }) => {
    const prefix = `rm${Date.now().toString(36)}`;
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await signInEmployee(otherPage, uniqueEmail(prefix), "/");
    expect((await otherPage.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
    await other.close();
    const name = prefix.replace(/^./, (c) => c.toUpperCase());

    expect((await page.request.get("/api/around")).status()).toBe(401);
    await signInEmployee(page, uniqueEmail("around-viewer"), "/");
    const around = await (await page.request.get("/api/around")).json();
    expect(around.remote).toContain(name);
    expect(Object.keys(around).sort()).toEqual(["leave", "remote", "today"]);

    const region = page.getByRole("region", { name: "Who's around today" });
    await expect(region.getByRole("button", { name: "In office", pressed: true })).toBeVisible();
    await region.getByRole("button", { name: "Remote" }).click();
    await expect(region.getByRole("list", { name: "Working remotely" }).getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
    await region.getByRole("button", { name: "On leave" }).click();
    await expect(region.getByRole("list", { name: "On leave" }).or(region.getByText("Nobody is on leave today."))).toBeVisible();

    // People: everyone, filterable, with today's status; the filter lives in the URL.
    await region.getByRole("link", { name: "See everyone" }).click();
    await expect(page).toHaveURL(/\/people$/);
    expect((await page.request.get("/api/directory")).ok()).toBe(true);
    const list = page.getByRole("list", { name: "People" });
    await expect(list.getByRole("listitem", { name: new RegExp(`^${name}$`) })).toContainText("Remote");
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Remote" }).click();
    await expect(page).toHaveURL(/\?show=remote$/);
    await expect(list.getByRole("listitem", { name: new RegExp(`^${name}$`) })).toBeVisible();
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "In office" }).click();
    await expect(page.getByRole("listitem", { name: new RegExp(`^${name}$`) })).toHaveCount(0);
    await page.getByLabel("Search by name or team").fill(name);
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Everyone" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
  });

  // Today counts as one of your days, so the full check-in card shows (skipped on a non-working day).
  async function plannedToday(page: import("@playwright/test").Page) {
    const res = await page.request.patch("/api/days", { data: { officeDays: [0, 1, 2, 3, 4, 5, 6] } });
    expect(res.ok()).toBe(true);
    test.skip(!(await res.json()).isOfficeDayToday, "today isn't a working day");
    await page.reload();
  }

  test("near the office: auto checks in by location on load and collapses to a chip", async ({ page, context, browser }) => {
    // Someone else is in, so "Who's around" has a person to show (it never lists you).
    const other = await browser.newContext();
    await signInOffice(await other.newPage(), uniqueEmail("home-colleague"));
    await other.close();
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await signInEmployee(page, uniqueEmail("home-in"), "/");
    await plannedToday(page);

    await expect(page.getByRole("button", { name: "Change today's status" })).toBeVisible();
    await expect(page.getByText(/^In office · \d{1,2}:\d{2}/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Check in remotely" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Who's around today" })).toBeVisible();
    // Your day: one midnight-to-midnight bar, with the check-in time on it.
    const day = page.getByRole("region", { name: "Your day" });
    await expect(day.getByRole("listitem", { name: /^In \d{1,2}:\d{2} (am|pm)$/ })).toHaveCount(1);
    await expect(day.getByText(/^In \d{1,2}:\d{2} (am|pm)$/)).toBeVisible();
    await expect(day).toContainText("12 am");
    await page.screenshot({ path: `output/playwright/m3-home-${test.info().project.name}.png`, fullPage: true });

    await page.getByRole("button", { name: "Check out", exact: true }).click();
    await expect(page.getByText(/^In office · \d{1,2}:\d{2} · Checked out$/)).toBeVisible();
    await expect(page.getByText(/^Checked out \d{1,2}:\d{2}/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Check out", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Change today's status" }).click();
    await expect(page.getByRole("button", { name: "Check in remotely" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Check in at office" }).first()).toBeVisible();
  });

  test("away from the office: shows distance and manual remote check-in immediately", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.99, longitude: 77.7 });
    await signInEmployee(page, uniqueEmail("home-far"), "/");
    await plannedToday(page);
    await expect(page.getByText(/about \d+(\.\d)? km from the office/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try office check-in" })).toBeVisible();
    await page.getByRole("button", { name: "Check in remotely" }).click();
    await expect(page.getByText(/^Remote · \d{1,2}:\d{2}/)).toBeVisible();
    await expect(page.getByRole("button", { name: "At the office" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Change today's status" })).toBeVisible();
  });

  test("remote to office: moving into the office upgrades today's check-in and keeps remote start", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.99, longitude: 77.7 });
    await signInEmployee(page, uniqueEmail("home-hybrid"), "/");
    await plannedToday(page);
    await page.getByRole("button", { name: "Check in remotely" }).click();
    await expect(page.getByText(/^Remote · \d{1,2}:\d{2}/)).toBeVisible();

    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await page.getByRole("button", { name: "At the office" }).click();
    await expect(page.getByText(/^In office · \d{1,2}:\d{2} \(remote \d{1,2}:\d{2}\)/)).toBeVisible();
  });

  test("location blocked: says so and shows manual remote check-in immediately", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-blocked"), "/");
    await plannedToday(page);
    await expect(page.getByText("Location is off for inhouse")).toBeVisible();
    await expect(page.getByRole("button", { name: "Check in remotely" })).toBeVisible();
  });

  test("on a day you're not planned in, near the office still auto checks in", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await signInEmployee(page, uniqueEmail("home-quiet"), "/");
    await expect(page.getByText(/^In office · \d{1,2}:\d{2}/)).toBeVisible();
  });

  test("large title greets by time of day; Your day shows only when something is due today", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-hello"), "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), /);
    const feed = await (await page.request.get("/api/feed")).json();
    const tea = await (await page.request.get("/api/tea")).json();
    const snacks = await (await page.request.get("/api/snacks")).json();
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const ist = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
    const due = !!tea.round || (snacks.shelf.length > 0 && (snacks.today.open || snacks.today.ordered)) || feed.posts.some((p: { type: string; closesAt?: string; startsAt?: string; closed?: boolean; cancelled?: boolean }) =>
      (p.type === "poll" && !p.closed && p.closesAt && ist(p.closesAt) === today) || (p.type === "event" && !p.cancelled && p.startsAt && ist(p.startsAt) === today));
    await expect(page.getByRole("region", { name: "Your day" })).toHaveCount(due ? 1 : 0);
    await expect(page.getByRole("region", { name: "Pinned" })).toBeVisible();
  });

  test("office days show a verdict, not counts", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-week"), "/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    await expect(pinned).toContainText(/more to plan|On track|Done for|No office days needed/);
    await expect(page.getByText(/\d+ in (the office|today)/)).toHaveCount(0);
    await expect(page.getByText(/\d+ done · \d+ planned/)).toHaveCount(0);
  });

  test("the bell, Wi-Fi and Speak up open their own pages", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-nav"), "/");
    await page.getByRole("link", { name: /^Notifications/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/notifications$/);
    await page.goto("/");
    await page.getByRole("link", { name: "Check now" }).click();
    await expect(page).toHaveURL(/\/wifi\?check=1$/);
    await page.goto("/");
    await page.getByRole("link", { name: /Speak up anonymously/ }).click();
    await expect(page).toHaveURL(/\/grievances$/);
  });

  test("the steps card shows what you've logged today and this week", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-steps"), "/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    await expect(pinned).toContainText("0 steps today");
    await expect(pinned).not.toContainText("this week");
    expect((await page.request.post("/api/steps", { data: { add: 2500 } })).ok()).toBe(true);
    await page.reload();
    await expect(pinned).toContainText("2,500 steps today");
    await expect(pinned).toContainText("2,500 this week");
  });

  test("links to the old Home panels go to the real page", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-old"), "/?view=days");
    await expect(page).toHaveURL(/\/days$/);
    await page.goto("/?view=admin-people");
    await expect(page).toHaveURL(/\/$/);
  });
});
