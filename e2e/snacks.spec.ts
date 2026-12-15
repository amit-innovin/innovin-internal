import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Tea & snacks (canvas: SnacksPhone / SnacksDesktop). Times are admin settings, so each test sets
// times that make "now" the state it needs, then puts the defaults back.
const DEFAULTS = { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" };
const LATE = { amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" };

async function asAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, "/");
  const shelf = async (name: string) => {
    const res = await page.request.post("/api/snacks", { data: { name, shelf: true } });
    expect(res.status()).toBe(201);
    return ((await res.json()).shelf as { id: string; name: string }[]).find((s) => s.name === name)!.id;
  };
  return {
    page,
    times: (t: object) => page.request.patch("/api/admin/snack-times", { data: { ...DEFAULTS, ...t } }),
    shelf,
    edit: (id: string, fields: object) => page.request.patch("/api/snacks", { data: { id, action: "edit", ...fields } }),
    order: (action: "order-placed" | "order-undo") => page.request.patch("/api/snacks", { data: { action } }),
    close: () => context.close(),
  };
}
const item = (page: Page, name: string) => page.locator(".sk-item").filter({ hasText: name }).first();
async function openAll(page: Page) {
  await expect(page.locator(".sk-sec-head").first()).toBeVisible();
  for (const head of await page.locator('.sk-sec-head[aria-expanded="false"]').all()) await head.click();
}
// The shared test shelf grows past the point where sections start collapsed; searching opens them.
async function find(page: Page, name: string) {
  if (isMobile(page) && !(await page.getByRole("textbox", { name: "Search the snack menu" }).isVisible())) await page.getByRole("button", { name: "Search snacks" }).click();
  await page.getByRole("textbox", { name: "Search the snack menu" }).fill(name.split(" ").pop()!);
}
const pickBtn = (page: Page, name: string) => item(page, name).getByRole("button", { name: new RegExp(`^(Pick|Picked:) ${name}`) });

test.describe("Tea & snacks", () => {
  test("before marking attendance: browse the menu and ideas, but picking and tea wait", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const name = uniqueText("Murukku");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      await admin.shelf(name);
      await signInEmployee(page, uniqueEmail("snacks-gate"), "/snacks");
      await find(page, name);
      const gate = page.getByRole("region", { name: "Mark attendance to pick" });
      await expect(gate).toContainText("You can browse the menu; picking and tea need you marked in today.");
      await expect(gate.getByRole("button", { name: "In the office" })).toBeVisible();
      await expect(pickBtn(page, name)).toBeDisabled();
      await expect(page.getByRole("region", { name: "Tea" }).getByRole("button", { name: "Yes" })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: /^Didn't find it\? Ideas/ })).toBeVisible();
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("checked in remotely: answer tea, pick, switch with Undo, and remove", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const a = uniqueText("Samosa"), b = uniqueText("Fruit bowl");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      await admin.shelf(a);
      await admin.shelf(b);
      await signInEmployee(page, uniqueEmail("snacks-remote"), "/");
      expect((await page.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
      await page.goto("/snacks");
      await openAll(page);

      const tea = page.getByRole("region", { name: "Tea" });
      await expect(tea).toContainText("Answer by");
      await tea.getByRole("button", { name: "Yes" }).click();
      await expect(tea).toContainText(/On the .+ tea list/);
      await tea.getByRole("button", { name: "Change" }).click();
      await expect(tea.getByRole("button", { name: "Skip" })).toBeVisible();

      await expect(page.getByText("Nobody sees who picked what")).toBeVisible();
      await pickBtn(page, a).click();
      await expect(pickBtn(page, a)).toHaveAttribute("aria-pressed", "true");
      await pickBtn(page, b).click();
      await expect(pickBtn(page, b)).toHaveAttribute("aria-pressed", "true");
      await expect(pickBtn(page, a)).toHaveAttribute("aria-pressed", "false");
      // Undo puts the earlier pick back.
      await page.locator("[data-sonner-toast]").filter({ hasText: `Switched to ${b}` }).getByRole("button", { name: "Undo" }).click();
      await expect(pickBtn(page, a)).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => (await (await page.request.get("/api/snacks")).json()).today.mine).toBe((await (await page.request.get("/api/snacks")).json()).shelf.find((s: { name: string }) => s.name === a).id);
      // Your pick shows in the bar (phones) or the Your pick card (desktop).
      const pickArea = isMobile(page) ? page.locator(".sk-bar") : page.getByRole("complementary", { name: "Your pick" });
      await expect(pickArea).toContainText(a);
      await pickBtn(page, a).click();
      await expect(pickBtn(page, a)).toHaveAttribute("aria-pressed", "false");
      await expect(pickArea).toContainText("No snack picked yet");
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("the menu: sections, prices, veg marks and notes; filters live in the address; off today hides it", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const sweet = uniqueText("Gulab jamun"), roll = uniqueText("Chicken roll");
    try {
      expect((await admin.times(LATE)).status()).toBe(200);
      const s1 = await admin.shelf(sweet);
      const s2 = await admin.shelf(roll);
      expect((await admin.edit(s1, { section: "sweet", priceRupees: 25, veg: true, note: "2 pieces" })).status()).toBe(200);
      expect((await admin.edit(s2, { section: "savoury", priceRupees: 45, veg: false })).status()).toBe(200);
      expect((await admin.edit(s2, { priceRupees: 5000 })).status()).toBe(400);
      expect((await admin.edit(s2, { section: "dinner" })).status()).toBe(400);
      await signInOffice(page, uniqueEmail("snacks-menu"));
      await page.goto("/snacks");
      await openAll(page);

      await expect(page.getByRole("region", { name: "Sweet" })).toContainText(sweet);
      await expect(item(page, sweet)).toContainText("₹25 · 2 pieces");
      await expect(item(page, sweet).getByRole("img", { name: "Veg" })).toBeVisible();
      await expect(item(page, roll).getByRole("img", { name: "Non-veg" })).toBeVisible();

      const chips = page.getByRole("group", { name: "Filters" });
      await chips.getByRole("button", { name: "Under ₹30" }).click();
      await expect(page).toHaveURL(/f=under30/);
      await expect(item(page, sweet)).toBeVisible();
      await expect(page.locator(".sk-item").filter({ hasText: roll })).toHaveCount(0);
      await chips.getByRole("button", { name: /Under ₹30/ }).click();
      await chips.getByRole("button", { name: "Veg only" }).click();
      await expect(page).toHaveURL(/f=veg/);
      await expect(page.locator(".sk-item").filter({ hasText: roll })).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("group", { name: "Filters" }).getByRole("button", { name: /Veg only/ })).toHaveAttribute("aria-pressed", "true");

      // Off today's menu: members don't see it; picking it directly is refused.
      expect((await admin.edit(s1, { offToday: true })).status()).toBe(200);
      await page.goto("/snacks");
      await openAll(page);
      await expect(page.getByText(roll).first()).toBeVisible();
      await expect(page.locator(".sk-item").filter({ hasText: sweet })).toHaveCount(0);
      expect((await page.request.patch("/api/snacks", { data: { id: s1, action: "pick" } })).status()).toBe(409);
      // Members never get to edit.
      expect((await page.request.patch("/api/snacks", { data: { id: s2, action: "edit", priceRupees: 1 } })).status()).toBe(403);
    } finally {
      await admin.times({});
      await admin.close();
    }
  });

  test("admins edit an item's section, price, type and note on the shelf", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const name = uniqueText("Cream bun");
    try {
      await admin.shelf(name);
      await signInEmployee(page, ADMIN_EMAIL, "/admin/office?tab=shelf");
      await page.getByRole("tab", { name: /^Shelf/ }).click();
      await page.getByRole("button", { name: `Edit ${name}` }).click();
      const sheet = page.getByRole("dialog", { name: `Edit ${name}` });
      await sheet.getByRole("button", { name: "Bakery" }).click();
      await sheet.getByLabel("Price").fill("60");
      await expect(sheet.getByRole("note")).toContainText("Over ₹50 a head");
      await sheet.getByLabel("Price").fill("20");
      await sheet.getByRole("button", { name: "Veg", exact: true }).click();
      await sheet.getByLabel(/Short note/).fill("Fresh from the bakery");
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByRole("tabpanel", { name: "Shelf" }).locator("li").filter({ hasText: name })).toContainText("Bakery · ₹20 · Veg");
      const row = ((await (await admin.page.request.get("/api/snacks")).json()).shelf as { name: string }[]).find((s) => s.name === name);
      expect(row).toMatchObject({ section: "bakery", priceRupees: 20, veg: true, note: "Fresh from the bakery", offToday: false });
    } finally {
      await admin.close();
    }
  });

  test("after the order time, picks are closed; once ordered it says so", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const name = uniqueText("Biscuits");
    try {
      await admin.shelf(name);
      expect((await admin.times({ orderAt: "00:01" })).status()).toBe(200);
      await signInOffice(page, uniqueEmail("snacks-late"));
      await page.goto("/snacks");
      await find(page, name);
      const menu = page.getByRole("region", { name: "Today's snack menu" });
      // Past the cut-off but nobody marked it ordered: closed, not "placed".
      await expect(menu).toContainText("Picks closed");
      await expect(menu).not.toContainText("Order placed");
      await expect(menu).toContainText("No snack for you today");
      await expect(pickBtn(page, name)).toBeDisabled();
      expect((await admin.order("order-placed")).status()).toBe(200);
      await page.reload();
      await expect(page.getByRole("region", { name: "Today's snack menu" })).toContainText("Order placed");
    } finally {
      await admin.order("order-undo");
      await admin.times({});
      await admin.close();
    }
  });

  test("an admin's extension shows on the menu", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    try {
      expect((await admin.times({ orderAt: "23:00" })).status()).toBe(200);
      const istNow = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(11, 16);
      test.skip(istNow >= "22:00", "the extension adds to the later of now and the cutoff");
      expect((await admin.page.request.post("/api/admin/snack-times", { data: { minutes: 30 } })).ok()).toBe(true);
      await signInOffice(page, uniqueEmail("snacks-ext"));
      await page.goto("/snacks");
      await expect(page.getByRole("region", { name: "Today's snack menu" })).toContainText("Extended +30 min by an admin");
    } finally {
      // An extension lasts all day; one at midnight never beats the usual cutoff, so it's undone.
      await admin.page.request.post("/api/admin/snack-times", { data: { orderAt: "00:00" } });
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
      await expect(tea).toContainText(/Answers closed at/);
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

      // Members: the menu with its photos, and no photo picker.
      await page.goto("/snacks");
      await find(page, snackName);
      await expect(item(page, snackName)).toBeVisible();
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
