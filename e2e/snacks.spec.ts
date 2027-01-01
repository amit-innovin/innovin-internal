import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Tea & snacks (boards SnacksPhone / SnacksDesktop / AdminOffice). Times are admin settings,
// so each test sets times that make "now" the state it needs, then puts the defaults back.
const DEFAULTS = { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" };
const LATE = { amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" };

async function asAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, "/");
  return {
    page,
    times: (t: object) => page.request.patch("/api/admin/snack-times", { data: { ...DEFAULTS, ...t } }),
    shelf: async (name: string, fields: object = {}) => {
      const res = await page.request.post("/api/snacks", { data: { name, shelf: true, ...fields } });
      expect(res.status(), `stock ${name}`).toBe(201);
      return ((await res.json()).shelf as { id: string; name: string }[]).find((x) => x.name === name)!;
    },
    order: (action: "order-placed" | "order-undo") => page.request.patch("/api/snacks", { data: { action } }),
    close: () => context.close(),
  };
}

// A menu row by its snack's name.
const row = (page: Page, name: string) => page.locator(".sn-row").filter({ hasText: name });
// Searching opens every section, so a row shows whatever else is on the shared test shelf.
async function find(page: Page, text: string) {
  await expect(page.getByRole("region", { name: "Today's snack menu" })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Search snacks" });
  if (await toggle.isVisible()) await toggle.click();
  await page.locator('input[aria-label="Search the snack menu"]:visible').fill(text);
}

test.describe("Tea & snacks", () => {
  test("not in the office: browse the menu; remote stays locked; check in at the office from the page to pick", async ({ page, browser, context }) => {
    const admin = await asAdmin(browser);
    const item = uniqueText("Makhana");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      await admin.shelf(item, { price: 30, section: "healthy" });
      await signInEmployee(page, uniqueEmail("snacks-gate"), "/snacks");
      const gate = page.getByRole("region", { name: "Check in at the office to pick" });
      await expect(gate).toBeVisible();
      await find(page, item);
      // Browsing works; picking is locked.
      await expect(row(page, item)).toContainText("₹30");
      await expect(row(page, item).getByRole("button", { name: new RegExp(`Pick ${item}`) })).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByRole("region", { name: /Didn't find it\? Ideas/ })).toBeVisible();

      // Tea and snacks are office-only: there's no Remote way in, and a remote day stays locked.
      await expect(gate.getByRole("button", { name: "Remote" })).toHaveCount(0);
      expect((await page.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
      await page.reload();
      await expect(gate).toContainText("You’re remote today");
      await find(page, item);
      await expect(row(page, item).getByRole("button", { name: new RegExp(`Pick ${item}`) })).toHaveAttribute("aria-disabled", "true");

      // Came in after all: checking in at the office from the gate unlocks picking.
      await context.grantPermissions(["geolocation"]);
      await context.setGeolocation({ latitude: 12.9352, longitude: 77.6241, accuracy: 20 });
      // Granting location can start the automatic check-in before the tap lands; either way the gate goes.
      await gate.getByRole("button", { name: "I’m in the office" }).click({ timeout: 5_000 }).catch(() => {});
      await expect(gate).toHaveCount(0);
      const pick = row(page, item).getByRole("button", { name: new RegExp(`Pick ${item}`) });
      await expect(pick).not.toHaveAttribute("aria-disabled", "true");
      await pick.click();
      await expect(row(page, item).getByRole("button", { name: new RegExp(`Picked: ${item}`) })).toHaveAttribute("aria-pressed", "true");
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("checked in: answer tea, pick one snack, switch it and undo the switch", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const tag = uniqueText("pick"), a = `Samosa ${tag}`, b = `Fruit bowl ${tag}`;
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      await admin.shelf(a, { price: 20, section: "savoury", note: "Two pieces" });
      await admin.shelf(b, { price: 40, section: "healthy" });
      await signInOffice(page, uniqueEmail("snacks-in"));
      await page.goto("/snacks");

      const tea = page.getByRole("region", { name: "Tea" });
      await expect(tea).toContainText("Answer by");
      await tea.getByRole("button", { name: "Yes" }).click();
      await expect(tea).toContainText("tea list");
      await tea.getByRole("button", { name: "Change" }).click();
      await expect(tea.getByRole("button", { name: "Skip" })).toBeVisible();

      await expect(page.getByRole("region", { name: "Today's snack menu" })).toContainText("Nobody sees who picked what");
      await find(page, tag);
      await expect(row(page, a)).toContainText("₹20 · Two pieces");
      await row(page, a).getByRole("button", { name: new RegExp(`Pick ${a}`) }).click();
      await expect(row(page, a).getByRole("button", { name: new RegExp(`Picked: ${a}`) })).toHaveAttribute("aria-pressed", "true");
      await row(page, b).getByRole("button", { name: new RegExp(`Pick ${b}`) }).click();
      await expect(row(page, b).getByRole("button", { name: new RegExp(`Picked: ${b}`) })).toBeVisible();
      await expect(page.getByText(`Switched to ${b}`)).toBeVisible();
      await page.locator("[data-sonner-toast]").filter({ hasText: `Switched to ${b}` }).getByRole("button", { name: "Undo" }).click();
      await expect(row(page, a).getByRole("button", { name: new RegExp(`Picked: ${a}`) })).toBeVisible();
      await expect(row(page, b).getByRole("button", { name: new RegExp(`Pick ${b}`) })).toBeVisible();
      await page.screenshot({ path: `output/playwright/m3-snacks-${test.info().project.name}.png`, fullPage: true });
      await row(page, a).getByRole("button", { name: new RegExp(`Picked: ${a}`) }).click();
      await expect(row(page, a).getByRole("button", { name: new RegExp(`Pick ${a}`) })).toBeVisible();
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("group deal: join with a backup; once ordered, a short deal gives you your backup", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const deal = uniqueText("Cold coffee"), backup = uniqueText("Lime soda");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      const d = await admin.shelf(deal, { price: 45, section: "drinks", min: 50 });
      await admin.shelf(backup, { price: 20, section: "drinks" });
      await signInOffice(page, uniqueEmail("snacks-deal"));
      // The server wants a plain item on today's menu as the backup.
      expect((await page.request.patch("/api/snacks", { data: { id: d.id, action: "pick" } })).status()).toBe(400);
      expect((await page.request.patch("/api/snacks", { data: { id: d.id, action: "pick", backup: d.id } })).status()).toBe(400);

      await page.goto("/snacks");
      await find(page, deal);
      await expect(row(page, deal)).toContainText("0/50 joined");
      await row(page, deal).getByRole("button", { name: new RegExp(`Join ${deal}`) }).click();
      const sheet = page.getByRole("dialog", { name: `${deal}, group deal` });
      await expect(sheet).toContainText("1 of 50 with you. Needs 49 more by");
      await expect(sheet.getByRole("button", { name: "Choose a backup first" })).toBeDisabled();
      await sheet.getByRole("radio", { name: backup }).click();
      await sheet.getByRole("button", { name: `Join, backup ${backup}` }).click();
      await expect(sheet).toHaveCount(0);
      await expect(row(page, deal).getByRole("button", { name: new RegExp(`Picked: ${deal}`) })).toBeVisible();
      await expect(row(page, deal)).toContainText("1/50 joined");

      expect((await admin.order("order-placed")).status()).toBe(200);
      await page.reload();
      const result = page.getByRole("region", { name: "Today's snack menu" }).getByRole("status");
      await expect(result).toContainText(`You're getting ${backup}`);
      await expect(result).toContainText(`${deal} got 1 of 50, so you get your backup.`);

      // Admin: the deal settled into the backup, and the vendor list says so.
      await admin.page.goto("/admin/office?tab=shelf");
      await expect(admin.page.getByText(new RegExp(`${deal}: 1 of 50, missed → ${backup} \\+1`))).toBeVisible();
      await expect(admin.page.locator(".sa-vendor")).toContainText(`${backup} × `);
      await expect(admin.page.locator(".sa-vendor")).not.toContainText(`${deal} × `);
    } finally {
      await admin.order("order-undo");
      await admin.times({});
      await admin.close();
    }
  });

  test("admins edit an item: price, section and off for today reach the menu", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const item = uniqueText("Kachori");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      await admin.shelf(item);
      await signInEmployee(page, ADMIN_EMAIL, "/admin/office?tab=shelf&sub=shelf");
      await page.getByRole("button", { name: `Edit ${item}` }).click();
      const editor = page.getByRole("dialog", { name: "Edit item" });
      await editor.getByRole("button", { name: "Set a price" }).click();
      await editor.getByRole("button", { name: "More price" }).click();
      await editor.getByRole("group", { name: "Section" }).getByRole("button", { name: "Savoury" }).click();
      // Saves as you go.
      await expect(editor.getByText("Saved ✓")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(editor).toHaveCount(0);
      await expect(page.getByRole("list", { name: "Savoury" })).toContainText(item);

      await page.goto("/snacks");
      await find(page, item);
      await expect(page.getByRole("region", { name: "Savoury" })).toContainText(item);
      await expect(row(page, item)).toContainText("₹25");

      await page.goto("/admin/office?tab=shelf&sub=shelf");
      await page.getByRole("switch", { name: `${item} on today's menu` }).click();
      await expect(page.getByRole("switch", { name: `${item} on today's menu` })).toHaveAttribute("aria-checked", "false");
      await page.goto("/snacks");
      await find(page, item);
      await expect(page.getByText("Nothing matches.")).toBeVisible();
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("after the order time, picks are closed", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const item = uniqueText("Biscuits");
    try {
      await admin.shelf(item);
      expect((await admin.times({ orderAt: "00:01" })).status()).toBe(200);
      await signInOffice(page, uniqueEmail("snacks-late"));
      await page.goto("/snacks");
      await find(page, item);
      const head = page.getByRole("region", { name: "Today's snack menu" });
      // Past the cut-off but nobody marked it ordered: closed, not "placed".
      await expect(head).toContainText("Picks closed");
      await expect(head).not.toContainText("Order placed");
      await expect(row(page, item).getByRole("button", { name: new RegExp(`Pick ${item}`) })).toHaveAttribute("aria-disabled", "true");
      expect((await admin.order("order-placed")).status()).toBe(200);
      await page.reload();
      await expect(head).toContainText("Order placed");
      await expect(head.getByRole("status")).toContainText("No snack for you today");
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
      const tea = page.getByRole("region", { name: "Tea" });
      await expect(tea.getByRole("button", { name: "Yes" })).toBeVisible();
      // The cut-off passes while the page is open.
      expect((await admin.times({ amAt: "23:58", amClose: "00:01", pmAt: "23:59", pmClose: "23:58" })).status()).toBe(200);
      const answer = page.waitForResponse((r) => r.url().endsWith("/api/tea") && r.request().method() === "POST");
      await tea.getByRole("button", { name: "Yes" }).click();
      expect((await answer).status()).toBe(409);
      await expect(tea).toContainText(/round is closed/);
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
      expect((await admin.times(LATE)).status()).toBe(200);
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
      await find(page, snackName);
      await expect(row(page, snackName)).toBeVisible();
      await expect(page.getByRole("button", { name: /Fetch possible images|Change photo/ })).toHaveCount(0);

      // Admins: a shelf row's photo opens the possible photos.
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
