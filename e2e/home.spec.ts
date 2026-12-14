import type { Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Today (design: https://claude.ai/artifact/1cR9t8dgrFiqAPsFeV1kPo): Apple Health-style summary in Material 3.
// Check-in is verified by location only; the office network is not proof.
test.describe("Home", () => {
  test("who's around: the In the office card and sheet show office, remote and leave by first name only", async ({ page, browser }) => {
    const prefix = `rm${Date.now().toString(36)}`;
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await signInEmployee(otherPage, uniqueEmail(prefix), "/");
    expect((await otherPage.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
    await other.close();
    const name = prefix.replace(/^./, (c) => c.toUpperCase());
    const inPrefix = `ro${Date.now().toString(36)}`;
    const inCtx = await browser.newContext();
    const inPage = await inCtx.newPage();
    await signInOffice(inPage, uniqueEmail(inPrefix));
    await inCtx.close();
    const inName = inPrefix.replace(/^./, (c) => c.toUpperCase());

    expect((await page.request.get("/api/around")).status()).toBe(401);
    await signInEmployee(page, uniqueEmail("around-viewer"), "/");
    const around = await (await page.request.get("/api/around")).json();
    expect(around.remote).toContain(name);
    expect(Object.keys(around).sort()).toEqual(["leave", "remote", "today"]);

    // The card: a live row of first-name faces; it opens the Who's around sheet.
    const card = page.getByRole("region", { name: "In the office" });
    await expect(card).toContainText("Live");
    await expect(card.getByRole("button", { name: "See who's in the office" }).first()).toBeVisible();
    if (!isMobile(page)) {
      await expect(card.getByText(inName, { exact: true })).toBeVisible();
      // The viewer isn't marked in the office, so they can't wave: no wave hint.
      await expect(card).not.toContainText("Hover a face to wave");
    } else {
      await expect(card).toContainText("Tap to see who's around");
    }
    await card.getByRole("button", { name: "See who's in the office" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Who's around" });
    await expect(sheet.getByRole("button", { name: /^In office \d+$/ })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByRole("listitem").filter({ hasText: inName })).toHaveCount(1);
    await sheet.getByRole("button", { name: /^Remote \d+$/ }).click();
    await expect(sheet.getByRole("listitem").filter({ hasText: name })).toContainText("Remote today");
    await sheet.getByRole("button", { name: /^On leave \d+$/ }).click();
    await expect(sheet.getByRole("list", { name: "On leave" }).or(sheet.getByText("Nobody is on leave today."))).toBeVisible();
    await page.keyboard.press("Escape");

    // People: everyone, filterable, with today's status; the filter lives in the URL.
    await page.goto("/people");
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

  test("wave from Who's around is held and can be undone", async ({ page, browser }) => {
    const prefix = `rw${Date.now().toString(36)}`;
    const otherCtx = await browser.newContext();
    const otherPage = await otherCtx.newPage();
    await signInOffice(otherPage, uniqueEmail(prefix));
    expect((await otherPage.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
    const name = prefix.replace(/^./, (c) => c.toUpperCase());
    await signInOffice(page, uniqueEmail("wave-viewer"));
    expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
    await page.goto("/");
    await page.getByRole("region", { name: "In the office" }).getByRole("button", { name: "See who's in the office" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Who's around" });
    await sheet.getByRole("button", { name: `Wave at ${name}` }).click();
    await expect(page.getByText(`Waving at ${name}…`)).toBeVisible();
    await expect(sheet.getByRole("button", { name: `Waved at ${name}` })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(sheet.getByRole("button", { name: `Wave at ${name}` })).toBeVisible();
    // Nothing was held back and then sent: the sender's list of today's hi stays empty.
    await page.waitForTimeout(6000);
    expect((await (await page.request.get("/api/days")).json()).sent).toEqual({});
    await otherCtx.close();
  });

  // Today counts as one of your days, so the full check-in card shows (skipped on a non-working day).
  async function plannedToday(page: import("@playwright/test").Page) {
    const res = await page.request.patch("/api/days", { data: { officeDays: [0, 1, 2, 3, 4, 5, 6] } });
    expect(res.ok()).toBe(true);
    test.skip(!(await res.json()).isOfficeDayToday, "today isn't a working day");
    await page.reload();
  }

  const card = (page: Page) => page.getByRole("region", { name: "Today's attendance" });
  // Phones open the Mark sheet; wider screens show both choices on the card (the desktop board).
  async function chooseRemote(page: Page) {
    if (isMobile(page)) {
      await card(page).getByRole("button", { name: "Mark attendance" }).click();
      await page.getByRole("dialog", { name: "Where are you working today?" }).getByRole("button", { name: /^Working remotely/ }).click();
    } else {
      await card(page).getByRole("button", { name: "Remote", exact: true }).click();
    }
  }
  async function chooseOffice(page: Page) {
    if (isMobile(page)) {
      await card(page).getByRole("button", { name: "Mark attendance" }).click();
      await page.getByRole("dialog", { name: "Where are you working today?" }).getByRole("button", { name: "In the office" }).click();
    } else {
      await card(page).getByRole("button", { name: "In the office", exact: true }).click();
    }
  }
  const undo = (page: Page) => page.getByRole("button", { name: "Undo" }).click();

  test("near the office: auto checks in by location on load", async ({ page, context, browser }) => {
    // Someone else is in, so "Who's around" has a person to show (it never lists you).
    const other = await browser.newContext();
    await signInOffice(await other.newPage(), uniqueEmail("home-colleague"));
    await other.close();
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await signInEmployee(page, uniqueEmail("home-in"), "/");
    await plannedToday(page);

    await expect(card(page)).toContainText("In the office today");
    await expect(card(page).getByRole("button", { name: "Change to remote today" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Check in/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "In the office" })).toBeVisible();
    // The day bar in Up next: attendance is marked, with no check-in time.
    const day = page.getByRole("region", { name: "Up next" }).getByRole("list", { name: "Your day" });
    await expect(day.getByRole("listitem", { name: "Marked, done" })).toBeVisible();
    await page.screenshot({ path: `output/playwright/m3-home-${test.info().project.name}.png`, fullPage: true });
    await expect(page.getByRole("button", { name: "Check out", exact: true })).toHaveCount(0);
  });

  test("away from the office: shows distance and offers remote", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.99, longitude: 77.7 });
    await signInEmployee(page, uniqueEmail("home-far"), "/");
    await plannedToday(page);
    await expect(page.getByText(/about \d+(\.\d)? km from the office/)).toBeVisible();
    await page.getByRole("alert").getByRole("button", { name: "Working remotely" }).click();
    await expect(card(page)).toContainText("Remote today");
    await expect(page.getByText(/about \d+(\.\d)? km from the office/)).toHaveCount(0);
    await expect(card(page).getByRole("button", { name: "Change to in the office today" })).toBeVisible();
  });

  test("location blocked: says so and offers remote", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-blocked"), "/");
    await plannedToday(page);
    await expect(page.getByText("Location is off for inhouse")).toBeVisible();
    await expect(page.getByRole("alert").getByRole("button", { name: "Working remotely" })).toBeVisible();
  });

  test("on a day you're not planned in, near the office still auto checks in", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await signInEmployee(page, uniqueEmail("home-quiet"), "/");
    await expect(card(page)).toContainText("In the office today");
  });

  test("mark attendance: remote with Undo", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-mark"), "/");
    await expect(card(page)).toContainText(isMobile(page) ? "Not marked yet" : "Mark attendance");
    await expect(card(page).getByRole("button", { name: "Wrong day? Request a fix" })).toBeVisible();
    await chooseRemote(page);
    await expect(card(page)).toContainText("Remote today");
    await expect(page.getByText("Marked: remote today")).toBeVisible();
    await undo(page);
    await expect(card(page)).not.toContainText("Remote today");
    await expect(card(page)).toContainText(isMobile(page) ? "Not marked yet" : "Mark attendance");
    expect((await (await page.request.get("/api/days")).json()).me).toBeNull();
  });

  test("change switches office and remote, Undo restores", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 12.99, longitude: 77.7 });
    await signInEmployee(page, uniqueEmail("home-change"), "/");
    expect((await page.request.post("/api/days", { data: { mode: "remote" } })).ok()).toBe(true);
    await page.reload();
    await expect(card(page)).toContainText("Remote today");

    await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241 });
    await card(page).getByRole("button", { name: "Change to in the office today" }).click();
    await expect(card(page)).toContainText("In the office today");
    await expect(page.getByText("Changed to in the office today")).toBeVisible();
    await undo(page);
    await expect(card(page)).toContainText("Remote today");
    await page.reload();
    await expect(card(page)).toContainText("Remote today");

    // And back: office to remote is instant, Undo returns to the office.
    expect((await page.request.post("/api/days", { data: { mode: "office", lat: 12.9352, lng: 77.6241, accuracyM: 20 } })).ok()).toBe(true);
    await page.reload();
    await card(page).getByRole("button", { name: "Change to remote today" }).click();
    await expect(card(page)).toContainText("Remote today");
    await expect(page.getByText("Changed to remote today")).toBeVisible();
    await undo(page);
    await expect(card(page)).toContainText("In the office today");
    expect((await (await page.request.get("/api/days")).json()).me.mode).toBe("office");
  });

  test("location blocked in the Mark sheet shows the problem card and offers remote", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-sheet-blocked"), "/");
    await chooseOffice(page);
    await expect(page.getByRole("dialog", { name: "Where are you working today?" })).toHaveCount(0);
    const problem = page.getByRole("alert").filter({ hasText: /Location is off for inhouse|Couldn't confirm your location/ });
    await expect(problem).toBeVisible();
    await problem.getByRole("button", { name: "Working remotely" }).click();
    await expect(card(page)).toContainText("Remote today");
    await expect(problem).toHaveCount(0);
  });

  test("request a fix: send is disabled until it differs and has a reason; after the held send the pending line shows", async ({ page, browser }) => {
    const email = uniqueEmail("home-fix");
    await signInEmployee(page, email, "/");
    const day = ((await (await page.request.get("/api/days/fix")).json()).days as { date: string }[])[0];
    // An admin recorded that day as remote.
    const admin = await browser.newContext();
    const adminPage = await admin.newPage();
    await signInEmployee(adminPage, ADMIN_EMAIL, "/admin");
    expect((await adminPage.request.post("/api/admin/days", { data: { email, date: day.date, mode: "remote" } })).ok()).toBe(true);
    await admin.close();
    await page.reload();

    await card(page).getByRole("button", { name: "Wrong day? Request a fix" }).click();
    const sheet = page.getByRole("dialog", { name: "Request a fix" });
    await expect(sheet.getByRole("heading", { name: "Request a fix" })).toBeVisible();
    await expect(sheet).toContainText("For a past day. An admin checks it; the day changes once they approve.");
    const label = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.date}T00:00:00Z`)) + " " + Number(day.date.slice(8));
    await expect(sheet.getByRole("button", { name: label, pressed: true })).toBeVisible();
    await expect(sheet).toContainText("Recorded: Remote");
    // It preselects the mode that differs from the record.
    await expect(sheet.getByRole("button", { name: "🏢 In the office", pressed: true })).toBeVisible();
    const sendBtn = sheet.getByRole("button", { name: "Send to admin" });
    await expect(sendBtn).toBeDisabled();
    await sheet.getByRole("button", { name: "Forgot to mark" }).click();
    await sheet.getByRole("button", { name: "🏠 Remote" }).click();
    await expect(sendBtn).toBeDisabled();
    await sheet.getByRole("button", { name: "🏢 In the office" }).click();
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText("Sending to admin…")).toBeVisible();
    await expect(page.getByText("Sending to admin…")).toHaveCount(0, { timeout: 10_000 });
    await expect(card(page)).toContainText("Fix requested · waiting for an admin");
    await page.reload();
    await expect(card(page)).toContainText("Fix requested · waiting for an admin");
    const pending = (await (await page.request.get("/api/days")).json()).pendingFixes;
    expect(pending).toEqual([expect.objectContaining({ date: day.date, to: "office" })]);
  });

  test("up next shows the day bar and what's left to do", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-hello"), "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), /);
    const upNext = page.getByRole("region", { name: "Up next" });
    await expect(upNext.getByRole("heading", { name: "Up next" })).toBeVisible();
    await expect(upNext.getByText(/^(\d+ to do|All done)$/)).toHaveText(/^(\d+ to do|All done)$/);
    // The bar covers the working day, 8 am to 8 pm; attendance sits early in the day and fills once marked.
    const bar = upNext.getByRole("list", { name: "Your day" });
    await expect(bar.getByRole("listitem", { name: "Mark attendance, to do" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Your day" })).toHaveCount(0);
    expect((await page.request.post("/api/days", { data: { mode: "remote" } })).ok()).toBe(true);
    await page.reload();
    await expect(bar.getByRole("listitem", { name: "Marked, done" })).toBeVisible();
    // Footer: Speak up, then Help. No Feedback row until its board ships.
    await expect(page.getByRole("link", { name: /How inhouse works/ })).toContainText("Install guide, office days, tea rounds and privacy");
    await expect(page.getByRole("link", { name: /^Feedback/ })).toHaveCount(0);
  });

  test("answering the last thing shows All done", async ({ page, browser }) => {
    // Someone else asks a poll, so there's at least one thing to answer on any day of the week.
    const authorCtx = await browser.newContext();
    const author = await authorCtx.newPage();
    await signInEmployee(author, uniqueEmail("home-poller"), "/");
    const closesOn = new Date(Date.now() + 5.5 * 3600_000 + 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await author.request.post("/api/notices", { data: { kind: "poll", title: uniqueText("Lunch where?"), options: ["Terrace", "Pizza"], closesOn } })).status()).toBe(201);
    await authorCtx.close();

    await signInOffice(page, uniqueEmail("home-alldone"));
    await page.goto("/");
    const upNext = page.getByRole("region", { name: "Up next" });
    const left = upNext.getByText(/^(\d+ to do|All done)$/);
    await expect(left).toHaveText(/^\d+ to do$/);
    await expect(page.getByText("All done for today. Enjoy the tea.")).toHaveCount(0);

    // Answer whatever is shown: the tea round, the poll, the next event, today's snack.
    await expect(async () => {
      if ((await left.textContent()) === "All done") return;
      const tea = upNext.getByRole("button", { name: "Yes please" });
      if (await tea.isVisible()) await tea.click();
      const poll = upNext.getByRole("group", { name: /^Poll: / });
      if ((await poll.isVisible()) && !(await poll.getByRole("button", { pressed: true }).count())) await poll.getByRole("button").first().click();
      const going = upNext.getByRole("button", { name: "I'm in" });
      if (await going.isVisible()) await going.click();
      const snack = page.getByRole("button", { name: /^Today's snack/ });
      if ((await snack.isVisible()) && /Pick a snack/.test((await snack.textContent()) ?? "") && /to order/.test((await snack.textContent()) ?? "")) {
        await snack.click();
        const sheet = page.getByRole("dialog", { name: "Today's snack" });
        await sheet.getByRole("group", { name: "Pick today's snack" }).getByRole("button").first().click();
        await sheet.getByRole("button", { name: "Done" }).click();
      }
      await expect(left).toHaveText("All done", { timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByText("All done for today. Enjoy the tea.")).toBeVisible();
    // Percentages show in place once you've voted.
    await expect(upNext.getByRole("group", { name: /^Poll: / })).toContainText("%");
  });

  test("phone order: Pinned comes right after the header", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInEmployee(page, uniqueEmail("home-order"), "/");
    await expect(page.getByRole("region", { name: "Up next" })).toBeVisible();
    const order = ["Today's attendance", "Pinned", "In the office", "Today's snack", "Up next", "From the team"];
    const labels = await page.locator(".m3-today section[aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    const seen = labels.filter((l, i): l is string => !!l && order.includes(l) && labels.indexOf(l) === i);
    expect(seen.slice(0, 2)).toEqual(["Today's attendance", "Pinned"]);
    expect(seen).toEqual(order.filter((l) => seen.includes(l)));
    // Speak up, then Help, at the end.
    const speak = await page.getByRole("link", { name: /Speak up anonymously/ }).boundingBox();
    const help = await page.getByRole("link", { name: /How inhouse works/ }).boundingBox();
    const upNext = await page.getByRole("region", { name: "Up next" }).boundingBox();
    expect(speak!.y).toBeGreaterThan(upNext!.y);
    expect(help!.y).toBeGreaterThan(speak!.y);
  });

  test("desktop: Up next is in the left column, Pinned in the right", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInEmployee(page, uniqueEmail("home-cols"), "/");
    const upNext = page.getByRole("region", { name: "Up next" });
    const pinned = page.getByRole("region", { name: "Pinned" });
    await expect(upNext).toBeVisible();
    await expect(pinned).toBeVisible();
    const u = (await upNext.boundingBox())!, p = (await pinned.boundingBox())!;
    const att = (await page.getByRole("region", { name: "Today's attendance" }).boundingBox())!;
    const office = (await page.getByRole("region", { name: "In the office" }).boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(u.x + u.width);
    expect(office.x).toBeCloseTo(p.x, 0);
    expect(att.x).toBeCloseTo(u.x, 0);
    // Pinned sits at the top of the right column, beside the header card.
    expect(p.y).toBeLessThan(u.y);
    expect(u.width).toBeGreaterThan(p.width);

    // The columns are Home's own: other pages that share .m3-today still stack in one column.
    for (const path of ["/feed", "/days"]) {
      await page.goto(path);
      const kids = page.locator(".m3-page.m3-today > *").filter({ visible: true });
      // Retried: the page swaps its loading state for the content while we measure.
      await expect(async () => {
        const [a, b] = [await kids.nth(0).boundingBox(), await kids.nth(1).boundingBox()];
        expect(a && b, path).toBeTruthy();
        expect(b!.y, path).toBeGreaterThanOrEqual(a!.y + a!.height - 1);
      }).toPass({ timeout: 10_000 });
    }
  });

  test("office days show count of target and plan a day with Undo", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-week"), "/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    await expect(pinned).toContainText(/\d+ of \d+/);
    await expect(pinned).toContainText(/On track this month|Tap a day to plan · \d+ to go|No office days needed/);
    await expect(page.getByText(/\d+ in (the office|today)/)).toHaveCount(0);
    const free = pinned.getByRole("button", { name: /tap to plan$/ }).first();
    test.skip(!(await free.count()), "no free future day left this week");
    const label = (await free.getAttribute("aria-label")) ?? "";
    const [, wd, num] = label.match(/^(\w+) (\d+):/) ?? [];
    const short = wd === "Today" ? "" : wd;
    await free.click();
    await expect(page.getByText(`Planned ${short} ${num}`)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(pinned.getByRole("button", { name: new RegExp(`^${wd} ${num}: tap to plan$`) })).toBeVisible();
  });

  test("no leave balances on Today", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-noleave"), "/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    await expect(pinned).toBeVisible();
    await expect(pinned).not.toContainText(/casual days left|Apply in Zoho/i);
    await expect(pinned.getByText("Leave", { exact: true })).toHaveCount(0);
  });

  test("Pinned: Office days across, then Wi-Fi and 10K steps side by side", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-pins"), "/");
    const pins = page.getByRole("region", { name: "Pinned" }).locator(".td-pin");
    await expect(pins).toHaveCount(3);
    const [office, wifi, steps] = await Promise.all([0, 1, 2].map(async (i) => (await pins.nth(i).boundingBox())!));
    expect(wifi.y).toBeGreaterThan(office.y + office.height - 1);
    expect(Math.abs(wifi.y - steps.y)).toBeLessThan(2);
    expect(steps.x).toBeGreaterThan(wifi.x + wifi.width - 1);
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

  test("today's snack is one line; the sheet picks with Undo", async ({ page, browser }) => {
    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    await signInEmployee(admin, ADMIN_EMAIL, "/");
    const times = (t: object) => admin.request.patch("/api/admin/snack-times", { data: { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30", ...t } });
    const a = uniqueText("Samosa"), b = uniqueText("Fruit bowl");
    try {
      expect((await times({ orderAt: "23:59" })).status()).toBe(200);
      await admin.request.post("/api/snacks", { data: { name: a, shelf: true } });
      await admin.request.post("/api/snacks", { data: { name: b, shelf: true } });
      await signInOffice(page, uniqueEmail("home-snack"));
      const row = page.getByRole("button", { name: /^Today's snack/ });
      await expect(row).toContainText("Pick a snack");
      await expect(row).toContainText(/\d+m \d\ds\s*to order/);
      await expect(page.getByRole("group", { name: "Pick today's snack" })).toHaveCount(0);

      await row.click();
      const sheet = page.getByRole("dialog", { name: "Today's snack" });
      await expect(sheet).toContainText("₹50 a head. Nobody sees who picked what.");
      await expect(sheet).toContainText(/\d+m \d\ds left/);
      await sheet.getByRole("button", { name: new RegExp(a) }).click();
      await expect(page.getByText(`Picked ${a}`)).toBeVisible();
      await expect(sheet.getByRole("button", { name: new RegExp(a), pressed: true })).toBeVisible();
      // Switching to another item: Undo puts the first one back.
      await sheet.getByRole("button", { name: new RegExp(b) }).click();
      await expect(page.getByText(`Picked ${b}`)).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).first().click();
      await expect(sheet.getByRole("button", { name: new RegExp(a), pressed: true })).toBeVisible();
      // Tapping your pick removes it; Undo re-picks it.
      await sheet.getByRole("button", { name: new RegExp(a) }).click();
      await expect(page.getByText("Removed your pick")).toBeVisible();
      await expect(sheet.getByRole("button", { pressed: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Undo" }).first().click();
      await expect(sheet.getByRole("button", { name: new RegExp(a), pressed: true })).toBeVisible();
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(sheet).toHaveCount(0);
      await expect(row).toContainText(a);
      await page.reload();
      await expect(page.getByRole("button", { name: /^Today's snack/ })).toContainText(a);
    } finally {
      await times({});
      await adminCtx.close();
    }
  });

  test("links to the old Home panels go to the real page", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-old"), "/?view=days");
    await expect(page).toHaveURL(/\/days$/);
    await page.goto("/?view=admin-people");
    await expect(page).toHaveURL(/\/$/);
  });
});
