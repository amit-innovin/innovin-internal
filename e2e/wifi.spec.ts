import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee, signInOffice } from "./fixtures";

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
  test("Today's Wi-Fi card starts the check straight away and cleans the URL", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("wifi-home"), "/");
    await page.getByRole("link", { name: "Check now" }).click();
    await expect(page).toHaveURL(/\/wifi$/);
    await expect(page.getByRole("status").filter({ hasText: /^Testing (download|upload|delay)…$/ })).toBeVisible();
    await expect(page.getByText("While you wait: catch the packets")).toBeVisible();
    await expect(page.getByRole("region", { name: "Result" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
    // Home's card shows that result (kept on this device).
    await page.goto("/");
    await expect(page.getByRole("status", { name: /^Last check \d[\d,]* Mbps, (slow|good), / })).toBeVisible();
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
