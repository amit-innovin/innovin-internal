import type { Browser, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, isMobile, signInEmployee, test, uniqueEmail } from "./fixtures";

// Admin ⌘K (board: AdminCommandK): Ctrl/⌘K or the phone 🔍 opens the palette; it finds people,
// pages and settings, walks with the keyboard, and does Needs you's actions with Undo.
async function member(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(`${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);
  await signInEmployee(page, email, "/days");
  const name = email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
  return { page, email, name, close: () => context.close() };
}
const palette = (page: Page) => page.getByRole("dialog", { name: "Jump to" });
const search = (page: Page) => palette(page).getByRole("combobox");
async function openPalette(page: Page) {
  if (isMobile(page)) await page.getByRole("button", { name: "Jump to", exact: true }).click();
  // The shortcut listens once the page has hydrated, so press again until the palette opens.
  else await expect(async () => {
    if (!(await palette(page).count())) await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(search(page)).toBeFocused();
}
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test.describe("Admin ⌘K", () => {
  test("opens, finds a person and opens them on People; Esc closes", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "ck-find");
    try {
      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      if (!isMobile(page)) await expect(page.getByRole("button", { name: "Jump to", exact: true })).toContainText(/Ctrl K|⌘K/);
      await openPalette(page);
      // Nothing typed: suggestions, with the audit log always offered.
      await expect(palette(page).getByRole("group", { name: "Suggested actions" })).toContainText("Open the audit log");
      await page.keyboard.press("Escape");
      await expect(palette(page)).toHaveCount(0);

      await openPalette(page);
      await search(page).fill(m.name);
      const person = palette(page).getByRole("group", { name: "People" }).getByRole("option").filter({ hasText: m.name });
      await expect(person).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Enter");
      await expect(palette(page)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/admin/people\\?person=${encodeURIComponent(m.email).replace(/\./g, "\\.")}`));
    } finally {
      await m.close();
    }
  });

  test("scopes, arrow keys and Backspace; a setting opens its Office tab", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    await openPalette(page);
    await palette(page).getByRole("button", { name: "Settings", exact: true }).click();
    await expect(palette(page).getByRole("button", { name: "Settings", exact: true })).toHaveAttribute("aria-pressed", "true");
    const opts = palette(page).getByRole("option");
    await expect(opts.first()).toContainText("Snack order time");
    await page.keyboard.press("ArrowDown");
    await expect(opts.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(opts.nth(1)).toContainText("Tea rounds");
    // Backspace in an empty search goes back to All.
    await page.keyboard.press("Backspace");
    await expect(palette(page).getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");

    await search(page).fill("tea rounds");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/office\?tab=tea/);

    await openPalette(page);
    await search(page).fill("zzqx nothing");
    await expect(palette(page)).toContainText("Nothing matches “zzqx nothing”");
  });

  test("Approve leave from the palette waits for Undo, then approves; the audit log shows it", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "ck-leave");
    try {
      const day = futureWorkday(isMobile(page) ? 6 : 5);
      const res = await m.page.request.post("/api/away", { data: { type: "leave", leaveType: "cl", startDate: day, endDate: day, halfDay: false, reason: "Family function" } });
      expect(res.ok()).toBe(true);
      const leave = await res.json() as { id: string };
      const status = async () => ((await (await m.page.request.get("/api/away?scope=mine")).json()) as { id: string; status: string }[]).find((r) => r.id === leave.id)?.status;

      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      await openPalette(page);
      await search(page).fill(`approve ${m.name}`);
      const action = palette(page).getByRole("option").filter({ hasText: `Approve ${m.name}’s leave` });
      await expect(action).toContainText("Sends");
      await action.click();
      await expect(palette(page)).toHaveCount(0);
      await toast(page, `Approving ${m.name}’s leave…`).getByRole("button", { name: "Undo" }).click();
      expect(await status()).toBe("pending");

      // Undo puts it back in the palette.
      await openPalette(page);
      await search(page).fill(`approve ${m.name}`);
      await palette(page).getByRole("option").filter({ hasText: `Approve ${m.name}’s leave` }).click();
      await expect.poll(status, { timeout: 15_000 }).toBe("approved");

      await page.goto(`/admin/audit?about=${encodeURIComponent(m.email)}&when=all`);
      const row = page.locator(".au-row").filter({ hasText: `approved ${m.name}` });
      await expect(row).toContainText("casual leave");
      await expect(row).toContainText("You");
      await expect(row.getByRole("button")).toContainText(/From Pending\s*→?\s*to Approved/);
    } finally {
      await m.close();
    }
  });
});
