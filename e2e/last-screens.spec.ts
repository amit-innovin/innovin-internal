import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Stage 9 (docs/superpowers/specs/2026-11-19-m3-last-screens-design.md): the last screens in
// Material 3, from the canvas boards M3EventDetails, M3Help, M3SignIn and M3AdminApp (Publish).
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);

async function signedIn(browser: Browser, email: string, next = "/") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, next);
  return { page, close: () => context.close() };
}

// Event details moved to events.spec.ts (canvas EventPhone / EventDesktop).

// Help (boards HelpPhone / HelpDesktop): install card, search, topics, and links to an answer.
test.describe("Help", () => {
  test("answers open one at a time; topics, search and an empty result", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("helper"), "/help");
    await expect(page.getByRole("heading", { level: 1, name: "How inhouse works" })).toBeVisible();
    // The first answer starts open; opening another closes it.
    const mark = page.getByRole("button", { name: /^How do I mark attendance\?/ });
    await expect(mark).toHaveAttribute("aria-expanded", "true");
    const leave = page.getByRole("button", { name: /^How do I apply for leave\?/ });
    await leave.click();
    await expect(leave).toHaveAttribute("aria-expanded", "true");
    await expect(mark).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText(/In Zoho People, where your approver decides/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Days ›" })).toHaveAttribute("href", "/days");

    // A topic keeps only its answers, and lives in the URL.
    const topics = page.getByRole("navigation", { name: "Topics" });
    await topics.getByRole("button", { name: "Privacy", exact: true }).click();
    await expect(page).toHaveURL(/\/help\?topic=privacy$/);
    await expect(page.getByRole("button", { name: /^What do notifications show\?/ })).toBeVisible();
    await expect(leave).toHaveCount(0);
    await topics.getByRole("button", { name: "All", exact: true }).click();
    await expect(page).toHaveURL(/\/help$/);

    // One or two matches open by themselves; no match points to Feedback.
    const search = page.getByRole("searchbox", { name: "Search help" });
    await search.fill("backup");
    await expect(page.getByRole("button", { name: /^How do tea and snacks work\?/ })).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/you pick a backup in case/)).toBeVisible();
    await search.fill("zzqx");
    await expect(page.getByText("No answer for “zzqx” yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ask in Feedback", exact: true })).toHaveAttribute("href", "/feedback");
    await expect(page.getByRole("link", { name: /^Still stuck\?/ })).toHaveAttribute("href", "/feedback");
    // Editing an Important announcement and what's measured are both built, so Help answers them.
    await search.fill("");
    await expect(page.getByText(/What does inhouse measure/).first()).toBeVisible();
  });

  test("Copy link copies a link that opens its answer", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signInEmployee(page, uniqueEmail("helplink"), "/help");
    await page.getByRole("button", { name: /^What does the Wi-Fi check do\?/ }).click();
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
    await expect(page.getByText("Link copied: it opens this answer")).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/\/help#help-wifi$/);
    await page.goto("/account");
    await page.goto(link);
    await expect(page.getByRole("button", { name: /^What does the Wi-Fi check do\?/ })).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: /^How do I mark attendance\?/ })).toHaveAttribute("aria-expanded", "false");
  });

  test("the install card fits the browser", async ({ page, isMobile }) => {
    await signInEmployee(page, uniqueEmail("helpinstall"), "/help");
    const card = page.getByRole("region", { name: "Install inhouse" });
    await expect(card).toBeVisible();
    // Headless Chrome offers no install prompt, so it shows written steps for its kind of device.
    await expect(card).toContainText(isMobile ? "Add to Home screen or Install" : "Install icon on the right of the address bar");
  });
});


test.describe("Sign in", () => {
  test("a greeting, Continue with Google, Speak up without signing in", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();
    await expect(page.getByText(/Use your @innovinlabs\.com Google account\./)).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveAttribute("href", /\/api\/auth\/google\?next=/);
    await expect(page.getByText("Lappy")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Speak up without signing in/ })).toHaveAttribute("href", "/grievances");
    await expect(page.getByText("New phone? Install inhouse from Help once you’re in.")).toBeVisible();
  });

  test("errors show once, plainly, and keep where you were going", async ({ page }) => {
    const errors: [string, string][] = [
      ["failed", "That didn’t work. Use your @innovinlabs.com Google account."],
      ["busy", "Too many tries. Wait a few minutes and try again."],
      ["left", "This account no longer has access."],
      ["unavailable", "Sign-in isn’t working right now. Try again in a minute."],
    ];
    for (const [code, text] of errors) {
      await page.goto(`/sign-in?next=%2Fadmin&auth=${code}`);
      await expect(page.getByRole("heading", { level: 1, name: "Let’s try that again" })).toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: text })).toHaveText(text);
    }
    // The error is dropped from the address bar (a refresh shows the plain page); ?next= stays.
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin$/);
    // (Next's route announcer is also role="alert", so count alerts that say something.)
    const anyError = page.getByRole("alert").filter({ hasText: /\S/ });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: /^Good / })).toBeVisible();
    await expect(anyError).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveAttribute("href", "/api/auth/google?next=%2Fadmin");
    // Unknown codes show nothing.
    await page.goto("/sign-in?auth=toString");
    await expect(page.getByRole("heading", { level: 1, name: /^Good / })).toBeVisible();
    await expect(anyError).toHaveCount(0);
  });

  test("tapping Google shows it's opening, once, and offers Try again when slow", async ({ page }) => {
    let starts = 0;
    // 204 keeps the browser on this page, so the loading state can be seen.
    await page.route("**/api/auth/google**", async (route) => { starts += 1; await route.fulfill({ status: 204 }); });
    await page.clock.install();
    await page.goto("/sign-in");
    const google = page.getByRole("link", { name: "Continue with Google" });
    await google.click();
    const opening = page.getByRole("link", { name: "Opening Google…" });
    await expect(opening).toHaveAttribute("aria-busy", "true");
    // A second tap (forced: the link is aria-disabled while loading) must not start another sign-in.
    await opening.click({ force: true });
    await page.waitForTimeout(300);
    expect(starts).toBe(1);
    await page.clock.fastForward(6000);
    await expect(page.getByText("Still waiting? Google may have opened in another tab.")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(google).toBeVisible();
    await expect(page.getByText(/Still waiting/)).toHaveCount(0);
  });
});

test.describe("Publish › Events", () => {
  test("an event takes details and an end time, and Edit changes them", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin/publish?tab=events");
    const title = uniqueText("Book club");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Date").fill(inDays(3));
    await page.getByLabel("Starts (IST)").fill("17:30");
    await page.getByLabel("Ends (optional)").fill("17:00");
    await expect(page.getByRole("alert").filter({ hasText: "End it after it starts" })).toBeVisible();
    await page.getByLabel("Ends (optional)").fill("19:00");
    await page.getByLabel("Place").fill("Library corner");
    await page.getByLabel("Details (optional)").fill("Chapter 1 to 3.");
    await page.getByRole("button", { name: "Post event" }).click();
    await expect(page.getByText(/^Posted/)).toBeVisible();

    const before = (await (await page.request.get("/api/events")).json()).find((e: { title: string }) => e.title === title);
    // Edit sits in the event's row once it's open.
    await page.getByRole("region", { name: "Events" }).getByRole("button", { name: new RegExp(title) }).first().click();
    await page.getByRole("button", { name: `Edit ${title}` }).click();
    const dialog = page.getByRole("dialog", { name: "Edit event" });
    await expect(dialog.getByLabel("Details (optional)")).toHaveValue("Chapter 1 to 3.");
    await expect(dialog.getByLabel("Ends (optional)")).toHaveValue("19:00");
    await dialog.getByLabel("Ends (optional)").fill("18:45");
    await dialog.getByLabel("Place").fill("Big room");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Saved. People going were told.")).toBeVisible();
    const event = (await (await page.request.get("/api/events")).json()).find((e: { title: string }) => e.title === title);
    expect(event).toMatchObject({ location: "Big room", body: "Chapter 1 to 3.", startsAt: before.startsAt }); // the IST time survives the round trip
    expect(before.endsAt).toBe(`${inDays(3)}T13:30:00.000Z`); // 19:00 IST
    expect(event.endsAt).toBe(`${inDays(3)}T13:15:00.000Z`); // 18:45 IST
  });
});

test.describe("Retired pages", () => {
  for (const [from, to] of [["/attendance", /\/days$/], ["/reading", /\/$/], ["/admin/tools", /\/admin$/]] as const) {
    test(`${from} goes to its new home`, async ({ page }) => {
      await signInEmployee(page, ADMIN_EMAIL, "/");
      await page.goto(from);
      await expect(page).toHaveURL(to);
    });
  }
});

test.describe("System pages", () => {
  test("the 404 is a Material 3 card with a way home", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("lost"), "/");
    const res = await page.goto("/profile");
    expect(res?.status()).toBe(404);
    const card = page.locator(".m3").filter({ has: page.getByRole("heading", { name: "Page not found" }) });
    await expect(card).toHaveCount(1);
    await expect(page.locator(".studio-main, .studio-nav")).toHaveCount(0); // no old top bar or frame
    await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
  });
});
