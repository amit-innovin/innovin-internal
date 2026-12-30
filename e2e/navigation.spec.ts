import { ADMIN_EMAIL, expect, test, signInEmployee, signInOffice } from "./fixtures";

test.describe("Navigation", () => {
  test("one set of five destinations, with Browse for everything else", async ({ page }) => {
    await signInEmployee(page, undefined, "/");
    const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await expect(main.getByRole("link", { name: "Today", exact: true })).toHaveAttribute("aria-current", "page");

    await main.getByRole("link", { name: "Days", exact: true }).click();
    await expect(page).toHaveURL(/\/days$/);
    await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Days", exact: true })).toHaveAttribute("aria-current", "page");

    await main.getByRole("link", { name: /^Feed(, \d+ new)?$/ }).click();
    await expect(page).toHaveURL(/\/feed$/);
    await expect(main.getByRole("link", { name: /^Feed(, \d+ new)?$/ })).toHaveAttribute("aria-current", "page");

    await main.getByRole("link", { name: "Browse", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Browse" })).toBeVisible();
    await page.getByRole("link", { name: /^10K steps/ }).click();
    await expect(page).toHaveURL(/\/steps$/);
    await expect(main.getByRole("link", { name: "Browse", exact: true })).toHaveAttribute("aria-current", "page");

    for (const [item, heading] of [["Settings", "Account"], ["Help", "How inhouse works"]]) {
      await page.goto("/");
      await page.getByRole("button", { name: "Account menu" }).filter({ visible: true }).click();
      await page.getByRole("menuitem", { name: item, exact: true }).click();
      if (heading === "Account") await expect(page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).last()).toBeVisible();
      else await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
  });

  test("retired routes redirect to their new homes", async ({ page }) => {
    await signInEmployee(page, undefined, "/");
    for (const [from, to] of [["/settings", /\/account$/], ["/events", /\/feed\/events$/], ["/board", /\/feed$/], ["/attendance", /\/days$/], ["/leave", /\/days$/], ["/reading", /\/$/]] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
  });

  test("an admin reaches the admin app from Account, and anyone reaches Help from Account", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/account");
    await page.getByRole("link", { name: /^Admin/ }).filter({ visible: true }).first().click();
    // The admin app opens on Today, greeting like member Home.
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / })).toBeVisible();
    await page.goto("/account");
    await page.getByRole("link", { name: /^How inhouse works/ }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "How inhouse works" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Feedback or Speak up?" })).toBeVisible();
  });

  test("main pages have no redundant back links; detail pages get one on phones", async ({ page, isMobile }) => {
    await signInEmployee(page, undefined, "/");
    for (const path of ["/feed", "/days", "/snacks", "/account"]) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Back to home" })).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Main" }).filter({ visible: true })).toBeVisible();
    }
    // Help is a detail page under Account: a back arrow on phones.
    await page.goto("/help");
    await expect(page.getByRole("link", { name: "Back to account" }).filter({ visible: true })).toHaveCount(isMobile ? 1 : 0);
    // Opened from the bell, Notifications shows a back arrow where there is no sidebar.
    await page.goto("/notifications");
    await expect(page.getByRole("link", { name: "Back to home" }).filter({ visible: true })).toHaveCount(isMobile ? 1 : 0);
    // Steps has no back arrow: the tab bar (phone) or the breadcrumb (desktop) leads back.
    await page.goto("/steps");
    await expect(page.getByRole("link", { name: /^Back/ }).filter({ visible: true })).toHaveCount(0);
  });

  test("Home reflects a day already marked", async ({ page }) => {
    await signInOffice(page);
    await page.goto("/");
    await expect(page.getByText("In the office today", { exact: true })).toBeVisible();
    // No times on Home: they stay in Admin.
    await expect(page.locator("main")).not.toContainText(/In the office today\s*·\s*\d/);
    await expect(page.getByRole("button", { name: "Mark attendance" })).toHaveCount(0);
  });

  test("unknown pages show the branded 404 with a way home", async ({ page }) => {
    await signInEmployee(page, undefined, "/");
    const res = await page.goto("/profile");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.getByRole("link", { name: "Back to home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  // Removed features: their old links (bookmarks, notifications, chat messages) go Home with a
  // temporary redirect — never a 404. The old query string rides along (Next passes it
  // through) and Home ignores it, so the assertion is on the path.
  // /people was retired, then came back on 4 Dec 2026 as the People directory: it opens there now.
  test("/people opens the People directory, even from an old ?ping= link", async ({ page }) => {
    await signInEmployee(page, undefined, "/");
    await page.goto("/people?ping=a%40innovinlabs.com");
    await expect(page).toHaveURL((url) => url.pathname === "/people");
    await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  });
  test("/people asks a signed-out visitor to sign in", async ({ page }) => {
    await page.goto("/people");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  for (const old of ["/pantry", "/planner", "/admin/pantry"]) {
    test(`old link ${old} lands on Home when signed in`, async ({ page }) => {
      await signInEmployee(page, undefined, "/");
      const res = await page.goto(old);
      expect(res?.status()).toBe(200);
      await expect(page).toHaveURL((url) => url.pathname === "/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
    test(`old link ${old} asks a signed-out visitor to sign in`, async ({ page }) => {
      await page.goto(old);
      await expect(page).toHaveURL(/\/sign-in/);
    });
  }

  test("navigation offers no removed feature and no Admin entry to a member", async ({ page, isMobile }) => {
    await signInEmployee(page, undefined, "/");
    const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await expect(main.getByRole("link").first()).toBeAttached();
    if (isMobile) await expect(main.getByRole("link")).toHaveText(["Today", /^\d*Feed$/, "Days", "Snacks", "Browse"]);
    else {
      await expect(main.getByRole("link", { name: /^(Today|Feed(, \d+ new)?|Days|Tea & snacks|Browse)$/ })).toHaveCount(5);
      await page.getByRole("button", { name: "Account menu" }).filter({ visible: true }).click();
      await expect(page.getByRole("menuitem")).toHaveText(["Settings", "Help", "Sign out"]);
    }
    await expect(page.getByRole("link", { name: /pantry|plans|people|reading/i, includeHidden: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Admin", exact: true, includeHidden: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Admin app", exact: true, includeHidden: true })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: /Admin/, includeHidden: true })).toHaveCount(0);
  });

  test("signed-in pages never overflow horizontally", async ({ page }) => {
    await signInOffice(page);
    for (const path of ["/", "/days", "/notifications", "/feed", "/snacks", "/steps", "/account", "/attendance", "/grievances", "/wifi", "/help"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    }
  });

  for (const missing of [false, true]) {
    test(`tab changes still land when view transitions ${missing ? "are missing" : "run"}`, async ({ page, consoleErrors }) => {
      if (missing) await page.addInitScript(() => { delete (Document.prototype as any).startViewTransition; });
      else {
        // Record the types React hands to the browser, to prove the directional transition ran.
        await page.addInitScript(() => {
          const calls: string[][] = ((window as any).__vtTypes = []);
          const orig = Document.prototype.startViewTransition;
          Document.prototype.startViewTransition = function (this: Document, arg?: any) {
            calls.push([...(arg?.types ?? [])]);
            return orig.call(this, arg);
          } as any;
        });
      }
      await signInEmployee(page, undefined, "/");
      const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
      await main.getByRole("link", { name: "Days", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
      await main.getByRole("link", { name: /^Feed(, \d+ new)?$/ }).click();
      await expect(page).toHaveURL(/\/feed$/);
      await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
      expect(consoleErrors).toEqual([]);
      if (!missing) expect((await page.evaluate(() => (window as any).__vtTypes as string[][])).flat()).toContain("nav-forward");
    });
  }
});
