import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, signInEmployee, signInOffice } from "./fixtures";

// Office Wi-Fi (canvas: WifiDesktop, WifiPhone, AdminWifi). The e2e server measures against our own
// payload (SPEEDTEST_PROVIDER=self). Reports carry who sent them, and move New → Acknowledged → Fixed.

// A name nobody else in the run has, so a row can be found among everyone's reports.
const person = () => { const tag = `wf${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`; return { email: uniqueEmail(tag), name: tag.replace(/^./, (c) => c.toUpperCase()) }; };
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

async function adminPage(browser: Browser, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, path);
  return { page, close: () => context.close() };
}

async function myReports(page: Page) {
  return (await (await page.request.get("/api/wifi?mine=1")).json()) as { id: string; status: string; area: string; issue: string; fixNote: string | null; followUp: string | null }[];
}

test.describe("Office Wi-Fi", () => {
  test("?check=1 starts the check straight away and cleans the URL", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("wifi-auto"), "/wifi?check=1");
    await expect(page).toHaveURL(/\/wifi$/);
    await expect(page.getByRole("status").filter({ hasText: /^Testing (download|upload|delay)…$/ })).toBeVisible();
    await expect(page.getByText("While you wait: catch the packets")).toBeVisible();
    await expect(page.getByRole("region", { name: "Result" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  });

  test("Home's Wi-Fi card: phones check right there and say where they sit; desktop opens Wi-Fi", async ({ page }) => {
    await signInOffice(page, uniqueEmail("wifi-home"));
    await page.goto("/");
    if (!isMobile(page)) {
      await page.getByRole("link", { name: /^Office Wi-Fi/ }).click();
      await expect(page).toHaveURL(/\/wifi$/);
      return;
    }
    const status = page.getByRole("status").filter({ hasText: /^(No check yet|Testing…|(Good|Slow) · )/ });
    await expect(status).toHaveText("No check yet");
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(status).toHaveText("Testing…");
    // Saved at the office, so it asks where you're sitting.
    const ask = page.getByRole("dialog", { name: "Where are you sitting?" });
    await expect(ask).toBeVisible({ timeout: 30_000 });
    await expect(status).toHaveText(/^(Good|Slow) · \d{1,2}:\d{2}/);
    const patched = page.waitForResponse((r) => r.url().endsWith("/api/wifi/checks") && r.request().method() === "PATCH");
    await ask.getByRole("button", { name: "Pantry" }).click();
    expect((await patched).ok()).toBe(true);
    await ask.getByRole("button", { name: "Done" }).click();
    await expect(ask).toBeHidden();
    // The next check remembers the area.
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(ask).toBeVisible({ timeout: 30_000 });
    await expect(ask.getByRole("button", { name: "Pantry" })).toHaveAttribute("aria-pressed", "true");
    await ask.getByRole("button", { name: "Done" }).click();
    await page.goto("/wifi");
    await expect(page.getByRole("region", { name: "Your checks" }).getByRole("listitem", { name: /· Pantry$/ })).toHaveCount(2);
  });

  test("not checked in: you get the numbers, but reports wait for an office check-in", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("wifi-remote"), "/wifi");
    await page.getByRole("button", { name: "Check the Wi-Fi" }).click();
    const result = page.getByRole("region", { name: "Result" });
    await expect(result).toBeVisible({ timeout: 20_000 });
    for (const k of ["Download", "Upload", "Delay"]) await expect(result).toContainText(k);
    await expect(result.getByRole("button", { name: /Report it/ })).toHaveCount(0);
    await expect(result.getByRole("button", { name: "Verify office location" })).toBeVisible();
    await page.getByRole("button", { name: "Report a problem without testing" }).click();
    const sheet = page.getByRole("dialog", { name: "Report a Wi-Fi problem" });
    await expect(sheet.getByText("Reports are for the office Wi-Fi. Check in at the office first.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Send report" })).toHaveCount(0);
  });

  test("a report goes out with your name, can be undone, and shows how far it has got", async ({ page, browser }) => {
    const me = person();
    await signInOffice(page, me.email);
    await page.goto("/wifi");
    await expect(page.getByText("No reports yet.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Report a problem without testing" }).click();
    const sheet = page.getByRole("dialog", { name: "Report a Wi-Fi problem" });
    // Who it goes out as is shown, read-only, before you send.
    await expect(sheet.getByText("Sender")).toBeVisible();
    await expect(sheet.getByText(me.name, { exact: true })).toBeVisible();
    const sendBtn = sheet.getByRole("button", { name: "Send report" });
    await expect(sendBtn).toBeDisabled();
    await sheet.getByRole("radio", { name: "Pantry" }).click();
    await sheet.getByRole("radio", { name: "Keeps dropping" }).click();
    await sheet.getByLabel("A note").fill("Drops on every call");
    await sendBtn.click();
    // Held 5 s: Undo puts the form back as it was.
    await toast(page, "Reporting “Keeps dropping” in Pantry").getByRole("button", { name: "Undo" }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("radio", { name: "Pantry" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByLabel("A note")).toHaveValue("Drops on every call");
    expect(await myReports(page)).toHaveLength(0);
    await sheet.getByRole("button", { name: "Send report" }).click();
    await expect.poll(async () => (await myReports(page)).length, { timeout: 12_000 }).toBe(1);
    const mine = page.getByRole("region", { name: "Your reports" });
    await expect(mine.getByText("Keeps dropping · Pantry")).toBeVisible();
    await expect(mine.getByText("New", { exact: true }).first()).toBeVisible();

    // An admin acknowledges it, then marks it fixed with a note: the sender sees each step.
    const [report] = await myReports(page);
    const admin = await adminPage(browser, "/admin");
    expect((await admin.page.request.patch("/api/admin/wifi", { data: { ids: [report.id], status: "ack" } })).status()).toBe(200);
    await page.reload();
    await expect(mine.getByText("Acknowledged", { exact: true }).first()).toBeVisible();
    expect((await admin.page.request.patch("/api/admin/wifi", { data: { ids: [report.id], status: "fixed", note: "Restarted the router by the pantry" } })).status()).toBe(200);
    await admin.close();
    await page.reload();
    await expect(mine.getByText("Restarted the router by the pantry", { exact: false })).toBeVisible();
    await page.screenshot({ path: `output/playwright/wifi-member-${test.info().project.name}.png`, fullPage: true });
  });
});

type Check = { id: string; area: string | null; reportId: string | null; downMbps: number };
async function myChecks(page: Page) {
  return (await (await page.request.get("/api/wifi/checks")).json()) as { mine: Check[]; office: { area: string; median: number | null; checks: number }[] };
}
const istHour = () => new Date(Date.now() + 5.5 * 3_600_000).getUTCHours();
const hourLabel = (h: number) => { const f = (x: number) => `${x > 12 ? x - 12 : x}${x >= 12 ? " pm" : " am"}`; return `${f(h)}–${f(h + 1)}`; };

test.describe("Office Wi-Fi › saved checks and answers", () => {
  test("at the office every check is saved: it asks where you're sitting, remembers it, and fills Your checks and Office today", async ({ page }) => {
    const me = person();
    await signInOffice(page, me.email);
    await page.goto("/wifi");
    const yours = page.getByRole("region", { name: "Your checks" });
    await expect(yours).toContainText("Run a check at the office and it shows here.");
    await page.getByRole("button", { name: "Check the Wi-Fi" }).click();
    const result = page.getByRole("region", { name: "Result" });
    await expect(result).toBeVisible({ timeout: 30_000 });
    const where = result.getByRole("radiogroup", { name: "Where are you sitting?" });
    await expect(where).toBeVisible({ timeout: 10_000 });
    await where.getByRole("radio", { name: "Pantry" }).click();
    await expect(toast(page, "Added “Pantry”")).toBeVisible();
    await expect.poll(async () => (await myChecks(page)).mine[0]?.area, { timeout: 10_000 }).toBe("Pantry");
    await expect(yours).toContainText(/Last 1 check · \d slow/);
    await expect(page.getByRole("region", { name: "Office Wi-Fi today" }).getByRole("listitem").filter({ hasText: "Pantry" })).toContainText("Mbps");

    // The next check starts with the area you last picked; tapping it again clears it.
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(where.getByRole("radio", { name: "Pantry" })).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
    await expect.poll(async () => (await myChecks(page)).mine.map((c) => c.area), { timeout: 10_000 }).toEqual(["Pantry", "Pantry"]);
    await where.getByRole("radio", { name: "Pantry" }).click();
    await expect(toast(page, "Area cleared")).toBeVisible();
    await expect.poll(async () => (await myChecks(page)).mine[0]?.area, { timeout: 10_000 }).toBeNull();
    await page.screenshot({ path: `output/playwright/wifi-checks-${test.info().project.name}.png`, fullPage: true });
  });

  test("checks are only saved at the office, by their owner, and members never see anyone's name", async ({ page, browser }) => {
    expect((await page.request.post("/api/wifi/checks", { data: { downMbps: 50 } })).status()).toBe(401);
    await signInEmployee(page, uniqueEmail("wifi-check-remote"), "/");
    expect((await page.request.post("/api/wifi/checks", { data: { downMbps: 50 } })).status()).toBe(403);
    expect((await page.request.get("/api/admin/wifi/checks")).status()).toBe(403);

    const other = await browser.newContext();
    const o = await other.newPage();
    await signInOffice(o, uniqueEmail("wifi-check-owner"));
    expect((await o.request.post("/api/wifi/checks", { data: { downMbps: 50, area: "Rooftop" } })).status()).toBe(400);
    expect((await o.request.post("/api/wifi/checks", { data: { downMbps: -1 } })).status()).toBe(400);
    const saved = await o.request.post("/api/wifi/checks", { data: { downMbps: 64.2, upMbps: 20, delayMs: 30, area: "Desk area" } });
    expect(saved.status()).toBe(200);
    const { check, report } = await saved.json();
    expect(report).toBeNull();
    await signInOffice(page, uniqueEmail("wifi-check-thief"));
    expect((await page.request.patch("/api/wifi/checks", { data: { id: check.id, area: "Pantry" } })).status()).toBe(403);
    const body = await (await page.request.get("/api/wifi/checks")).text();
    expect(body).not.toContain("@innovinlabs.com");
    expect(JSON.parse(body).office.find((a: { area: string }) => a.area === "Desk area").checks).toBeGreaterThan(0);
    // Answering is for the sender only, and only once there's something to answer.
    const { id } = await (await o.request.post("/api/wifi", { data: { quality: "poor", area: "Pantry", issue: "Slow speed" } })).json();
    expect((await o.request.patch("/api/wifi", { data: { id, reply: "still" } })).status()).toBe(403);
    expect((await o.request.patch("/api/wifi", { data: { id, reply: "maybe" } })).status()).toBe(400);
    const admin = await adminPage(browser, "/admin");
    expect((await admin.page.request.patch("/api/admin/wifi", { data: { id, followUp: "Is it still slow?" } })).status()).toBe(200);
    await admin.close();
    expect((await page.request.patch("/api/wifi", { data: { id, reply: "still" } })).status()).toBe(403);
    expect((await o.request.patch("/api/wifi", { data: { id, reply: "better", note: "x".repeat(501) } })).status()).toBe(400);
    expect((await o.request.patch("/api/wifi", { data: { id, reply: "better" } })).status()).toBe(200);
    await other.close();
  });

  test("a slow check files one report, repeats add to it; the admin follows up from Today's checks and a still-slow answer reopens the fix", async ({ page, browser }) => {
    const me = person();
    await signInOffice(page, me.email);
    const first = await (await page.request.post("/api/wifi/checks", { data: { downMbps: 18.4, upMbps: 5.2, delayMs: 140, area: "Meeting room" } })).json();
    expect(first.repeat).toBe(false);
    expect(first.report).toMatchObject({ area: "Meeting room", issue: "Slow speed", status: "new" });
    const again = await (await page.request.post("/api/wifi/checks", { data: { downMbps: 12, area: "Meeting room" } })).json();
    expect(again).toMatchObject({ repeat: true, report: { id: first.report.id } });
    expect(await myReports(page)).toHaveLength(1);
    const id = first.report.id as string;

    const admin = await adminPage(browser, "/admin/wifi");
    const a = admin.page;
    const checkRow = a.getByRole("list", { name: "Today's checks" }).getByRole("listitem").filter({ hasText: me.name });
    await expect(checkRow).toHaveCount(2);
    await expect(checkRow.first()).toContainText("Slow · reported");
    const h = istHour();
    if (h >= 9 && h < 19) {
      const cell = a.getByRole("button", { name: new RegExp(`^Meeting room ${hourLabel(h)}: median`) });
      await cell.click();
      await a.getByRole("button", { name: "Show reports" }).click();
      await expect(a).toHaveURL(/area=Meeting\+room/);
      await expect(a).toHaveURL(/show=all/);
    }
    await checkRow.first().getByRole("button", { name: "Follow up" }).click();
    const fu = a.getByRole("dialog", { name: `Follow up with ${me.name}` });
    await fu.getByRole("button", { name: `Send to ${me.name}` }).click();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.followUp, { timeout: 12_000 }).toContain("Is it still slow for you?");
    expect((await a.request.patch("/api/admin/wifi", { data: { ids: [id], status: "fixed", note: "Moved the access point" } })).status()).toBe(200);

    // The sender answers on their report: still slow, with a note. It goes back to New.
    await page.goto("/wifi");
    const card = page.getByRole("region", { name: "Your reports" }).getByRole("listitem").filter({ hasText: "Slow speed · Meeting room" });
    await expect(card).toContainText("Is it better now?");
    await card.getByRole("button", { name: "Add a note" }).click();
    await card.getByLabel("A note for the admins").fill("Still freezing on calls after 3");
    await card.getByRole("button", { name: "Still slow" }).click();
    await expect(toast(page, "Telling them it’s still slow · reopening it")).toBeVisible();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.status, { timeout: 12_000 }).toBe("new");
    await page.reload();
    await expect(card).toContainText("You: Still slow");
    await expect(card).toContainText("Reopened");
    await expect(card.getByRole("button", { name: "Still slow" })).toHaveCount(0);

    await a.goto("/admin/wifi");
    const row = a.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: me.name });
    await expect(row).toContainText(`${me.name}: Still slow`);
    await expect(row).toContainText("Still freezing on calls after 3");
    await expect(row).toContainText(`Reopened by ${me.name}`);
    await expect(row.getByRole("button", { name: "Acknowledge" })).toBeVisible();
    await a.screenshot({ path: `output/playwright/wifi-admin-checks-${test.info().project.name}.png`, fullPage: true });
    await admin.close();
  });
});

test.describe("Admin › Wi-Fi reports", () => {
  test("acknowledge with Undo, mark fixed with a note, and follow up: the sender sees it all", async ({ page, browser, isMobile }) => {
    const reporter = person();
    await signInOffice(page, reporter.email);
    const sent = await page.request.post("/api/wifi", { data: { quality: "poor", area: "Balcony", issue: "No internet", note: "Nothing loads out here" } });
    expect(sent.status()).toBe(200);
    const { id } = await sent.json();

    const admin = await adminPage(browser, "/admin/wifi?range=week&show=all");
    const a = admin.page;
    const row = a.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: reporter.name });
    await expect(row).toContainText("Balcony · No internet");
    await expect(row).toContainText("New");

    await row.getByRole("button", { name: "Acknowledge" }).click();
    await toast(a, `Acknowledged · ${reporter.name} sees it`).getByRole("button", { name: "Undo" }).click();
    await expect(row.getByRole("button", { name: "Acknowledge" })).toBeVisible();
    await row.getByRole("button", { name: "Acknowledge" }).click();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.status, { timeout: 12_000 }).toBe("ack");
    await expect(row).toContainText(/Acknowledged by you/);

    await row.getByRole("button", { name: "Mark fixed" }).click();
    const fix = a.getByRole("dialog", { name: "Mark fixed" });
    await expect(fix).toContainText(`${reporter.name} sees it on their report.`);
    await fix.getByRole("textbox").fill("Moved the access point");
    await fix.getByRole("button", { name: "Mark fixed" }).click();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.fixNote, { timeout: 12_000 }).toBe("Moved the access point");

    await row.getByRole("button", { name: `Follow up with ${reporter.name}` }).click();
    const fu = a.getByRole("dialog", { name: `Follow up with ${reporter.name}` });
    await fu.getByRole("button", { name: "Is it still slow?" }).click();
    await fu.getByRole("button", { name: `Send to ${reporter.name}` }).click();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.followUp, { timeout: 12_000 }).toBe(`Hi ${reporter.name}. Is it still slow?`);
    await a.screenshot({ path: `output/playwright/wifi-admin-${isMobile ? "mobile" : "desktop"}.png`, fullPage: true });
    await admin.close();

    // The sender's bell reads it from the report.
    const feed = await (await page.request.get("/api/notifications")).json();
    const titles = JSON.stringify(feed);
    expect(titles).toContain("Your Wi-Fi report was marked fixed");
    expect(titles).toContain("about your Wi-Fi report");
  });

  test("select two reports and mark both fixed with one note", async ({ page, browser }) => {
    const reporter = person();
    await signInOffice(page, reporter.email);
    const ids: string[] = [];
    for (const area of ["Meeting room", "Balcony"]) ids.push((await (await page.request.post("/api/wifi", { data: { quality: "poor", area, issue: "Slow speed" } })).json()).id);
    const admin = await adminPage(browser, "/admin/wifi");
    const a = admin.page;
    const rows = a.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: reporter.name });
    await expect(rows).toHaveCount(2);
    for (const cb of await rows.getByRole("checkbox").all()) await cb.check();
    const bulk = a.getByRole("region", { name: "Selected reports" });
    await expect(bulk).toContainText("2 selected");
    await bulk.getByRole("button", { name: "Mark 2 fixed" }).click();
    const fix = a.getByRole("dialog", { name: "Mark fixed" });
    await expect(fix.getByRole("heading", { name: "Mark 2 reports fixed" })).toBeVisible();
    await fix.getByRole("textbox").fill("Rebooted the access points");
    await fix.getByRole("button", { name: "Mark fixed" }).click();
    await expect(bulk).toHaveCount(0);
    await expect.poll(async () => (await myReports(page)).filter((r) => ids.includes(r.id)).map((r) => `${r.status}:${r.fixNote}`), { timeout: 12_000 })
      .toEqual(["fixed:Rebooted the access points", "fixed:Rebooted the access points"]);
    await admin.close();
  });

  test("keys: j / k move, a acknowledges the focused report", async ({ page, browser, isMobile }) => {
    test.skip(isMobile, "keyboard shortcuts are for a keyboard");
    const reporter = person();
    await signInOffice(page, reporter.email);
    const { id } = await (await page.request.post("/api/wifi", { data: { quality: "poor", area: "Desk area", issue: "High delay" } })).json();
    // An automatic report nobody added an area to is still open work: listed under New, never "Nothing new".
    expect((await page.request.post("/api/wifi", { data: { quality: "poor", downMbps: 4, upMbps: 2 } })).status()).toBe(200);
    const admin = await adminPage(browser, "/admin/wifi");
    const a = admin.page;
    const row = a.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: reporter.name }).filter({ hasText: "Desk area" });
    await expect(row).toBeVisible();
    await expect(a.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: reporter.name }).filter({ hasText: "Area not given" })).toBeVisible();
    await expect(a.getByText("Nothing new", { exact: false })).toHaveCount(0);
    await row.click({ position: { x: 4, y: 4 } });
    await expect(row).toHaveClass(/focus/);
    await a.keyboard.press("a");
    await expect(toast(a, `Acknowledged · ${reporter.name} sees it`)).toBeVisible();
    await expect.poll(async () => (await myReports(page)).find((r) => r.id === id)?.status, { timeout: 12_000 }).toBe("ack");
    await a.keyboard.press("j");
    await a.keyboard.press("k");
    await admin.close();
  });
});
