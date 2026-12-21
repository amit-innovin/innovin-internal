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

test.describe("Help", () => {
  test("questions open one at a time, with today's answers", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("helper"), "/help");
    await expect(page.locator(".m3")).not.toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();
    const install = page.getByRole("button", { name: "How do I install Inhouse on Mac, iPhone or Android?" });
    await install.click();
    await expect(install).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/Add to Dock/)).toBeVisible();
    await expect(page.getByText(/Add to Home Screen/)).toBeVisible();
    await expect(page.getByText(/Add to Home screen/)).toBeVisible();
    const leave = page.getByRole("button", { name: "How do I apply for leave?" });
    await leave.click();
    await expect(leave).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/In Zoho People, where your approver decides/)).toBeVisible();
    const speak = page.getByRole("button", { name: "Is Speak up really anonymous?" });
    await speak.click();
    await expect(leave).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText(/They don’t see your name, email or device/)).toBeVisible();
    // Nothing from the old app: no Remote mode, no in-app leave approvals, no Urgent.
    await expect(page.getByText(/choose Remote|approves or rejects|Mark it Urgent/)).toHaveCount(0);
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
      ["busy", "Too many tries. Wait a minute and try again."],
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
