import type { Browser } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Tea & snacks (prototype: docs/design/m3/Prototype.dc.html, "Snacks"). Times are admin settings,
// so each test sets times that make "now" the state it needs, then puts the defaults back.
const DEFAULTS = { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" };

async function asAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, "/");
  return {
    times: (t: object) => page.request.patch("/api/admin/snack-times", { data: { ...DEFAULTS, ...t } }),
    shelf: (name: string) => page.request.post("/api/snacks", { data: { name, shelf: true } }),
    order: (action: "order-placed" | "order-undo") => page.request.patch("/api/snacks", { data: { action } }),
    close: () => context.close(),
  };
}

test.describe("Tea & snacks", () => {
  test("before checking in: one card that sends you to Home, and suggestions", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("snacks-gate"), "/snacks");
    const gate = page.getByRole("region", { name: "Check in first for tea & snacks" });
    await expect(gate).toContainText("Check in on Home (at the office or remotely) to book tea and pick a snack.");
    await expect(page.getByRole("heading", { name: "Today's snacks" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Suggestions for coming days" })).toBeVisible();
    await gate.getByRole("link", { name: "Check in" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("checked in remotely (without office location): unlocks tea & snacks", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const item = uniqueText("Makhana");
    try {
      expect((await admin.times({ amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" })).status()).toBe(200);
      await admin.shelf(item);
      await signInEmployee(page, uniqueEmail("snacks-remote"), "/");
      expect((await page.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
      await page.goto("/snacks");
      await expect(page.getByRole("button", { name: "Yes, I'll have tea" })).toBeVisible();
      const today = page.getByRole("region", { name: "Today's snacks" });
      await today.locator("div").filter({ hasText: item }).getByRole("button", { name: "Pick this" }).last().click();
      await expect(today.locator("div").filter({ hasText: item }).getByRole("button", { name: "Your pick" })).toBeVisible();
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("checked in: answer the tea round, pick one snack and switch it", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const a = uniqueText("Samosa"), b = uniqueText("Fruit bowl");
    try {
      expect((await admin.times({ amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" })).status()).toBe(200);
      await admin.shelf(a);
      await admin.shelf(b);
      await signInOffice(page, uniqueEmail("snacks-in"));
      await page.goto("/snacks");

      const tea = page.getByRole("region", { name: /Tea round at|on the tea list/ });
      await expect(tea).toContainText("Answer by");
      await tea.getByRole("button", { name: "Yes, I'll have tea" }).click();
      await expect(page.getByText(/You're on the list\./)).toBeVisible();
      await page.getByRole("button", { name: "Change answer" }).click();
      await expect(page.getByRole("button", { name: "Skip" })).toBeVisible();

      const today = page.getByRole("region", { name: "Today's snacks" });
      const row = (name: string) => today.locator("div").filter({ hasText: name }).filter({ has: page.getByRole("button") }).last();
      await expect(today).toContainText("Nobody sees who picked what.");
      await row(a).getByRole("button", { name: "Pick this" }).click();
      await expect(row(a).getByRole("button", { name: "Your pick" })).toHaveAttribute("aria-pressed", "true");
      await row(b).getByRole("button", { name: "Switch to this" }).click();
      await expect(row(a).getByRole("button", { name: "Switch to this" })).toBeVisible();
      await row(b).getByRole("button", { name: "Your pick" }).click();
      await expect(row(b).getByRole("button", { name: "Pick this" })).toBeVisible();
      await page.screenshot({ path: `output/playwright/m3-snacks-${test.info().project.name}.png`, fullPage: true });
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("after the order time, picks are closed", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    try {
      await admin.shelf(uniqueText("Biscuits"));
      expect((await admin.times({ orderAt: "00:01" })).status()).toBe(200);
      await signInOffice(page, uniqueEmail("snacks-late"));
      await page.goto("/snacks");
      const today = page.getByRole("region", { name: "Today's snacks" });
      // Past the cut-off but nobody marked it ordered: closed, not "placed".
      await expect(today).toContainText("Picks closed");
      await expect(today).toContainText("Picks are closed for today.");
      await expect(today).not.toContainText("Order placed");
      await expect(today.getByRole("button", { name: /Pick this|Switch to this/ })).toHaveCount(0);
      expect((await admin.order("order-placed")).status()).toBe(200);
      await page.reload();
      await expect(today).toContainText("Order placed");
      await expect(today).toContainText("Today's order is in. Picks open again tomorrow.");
    } finally {
      await admin.order("order-undo");
      await admin.times({});
      await admin.close();
    }
  });

  test("answering just after the cut-off shows the closed round, not an error", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    try {
      expect((await admin.times({ amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58" })).status()).toBe(200);
      await signInOffice(page, uniqueEmail("snacks-cutoff"));
      await page.goto("/snacks");
      await expect(page.getByRole("button", { name: "Yes, I'll have tea" })).toBeVisible();
      // The cut-off passes while the page is open.
      expect((await admin.times({ amAt: "23:58", amClose: "00:01", pmAt: "23:59", pmClose: "23:58" })).status()).toBe(200);
      const answer = page.waitForResponse((r) => r.url().endsWith("/api/tea") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Yes, I'll have tea" }).click();
      expect((await answer).status()).toBe(409);
      await expect(page.getByText(/round is closed\./)).toBeVisible();
      // Checked at once: toHaveCount would wait for a toast to fade and pass anyway.
      expect(await page.locator("[data-sonner-toast]").count()).toBe(0);
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("members get photos without a picker; admins can browse possible photos for the shelf", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const snackName = uniqueText("Makhana");
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0ioAAAAASUVORK5CYII=",
      "base64",
    );
    try {
      expect((await admin.times({ amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" })).status()).toBe(200);
      await admin.shelf(snackName);
      await signInOffice(page, uniqueEmail("snacks-photos"));

      await page.route("**/api/snacks/images**", async (route) => {
        const q = new URL(route.request().url()).searchParams.get("q") ?? snackName;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            query: q,
            images: [
              { index: 0, title: "Roasted makhana", source: "Wikipedia", src: `/api/snacks/image?q=${encodeURIComponent(q)}&i=0` },
              { index: 1, title: "Peri peri makhana", source: "Open Food Facts", src: `/api/snacks/image?q=${encodeURIComponent(q)}&i=1` },
            ],
          }),
        });
      });
      // A regex, not "**/api/snacks/image**": that glob also matches /api/snacks/images, and the
      // route added last wins, so the image search would get a PNG back.
      await page.route(/\/api\/snacks\/image\?/, async (route) => {
        await route.fulfill({ status: 200, contentType: "image/png", body: tinyPng });
      });

      // Members: today's snacks with their photos, and no photo picker.
      await page.goto("/snacks");
      const today = page.getByRole("region", { name: "Today's snacks" });
      await expect(today).toContainText(snackName);
      await expect(page.getByRole("button", { name: "Photos" })).toHaveCount(0);

      // Admins: the shelf's Images button opens the possible photos.
      await signInEmployee(page, ADMIN_EMAIL, "/admin/office?tab=shelf");
      await page.getByRole("tab", { name: /^Shelf/ }).click();
      await page.getByRole("button", { name: `Fetch possible images for ${snackName}` }).click();

      const sheet = page.getByRole("dialog", { name: /Possible images for/ });
      await expect(sheet).toBeVisible();
      const targetChip = sheet.getByRole("button", { name: snackName, exact: true });
      if (await targetChip.isVisible().catch(() => false)) await targetChip.click();
      await expect(sheet.getByText("Roasted makhana")).toBeVisible();
      await expect(sheet.getByText("Peri peri makhana")).toBeVisible();
      await sheet.getByRole("button", { name: /Peri peri makhana/ }).click();
      await expect(sheet.getByRole("button", { name: /Peri peri makhana/ })).toHaveAttribute("aria-pressed", "true");
    } finally {
      await admin.times({});
      await admin.close();
    }
  });
});
