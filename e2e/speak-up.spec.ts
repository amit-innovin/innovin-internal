import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// Speak up (canvas: SpeakUpPhone, SpeakUpDesktop): a private, anonymous message to admins, from this
// device, signed in or not. The draft and the identifying-detail tips stay on the device.
test.describe("Speak up", () => {
  test("signed out: no app shell, send anonymously with a topic, and see it under My reports", async ({ page }) => {
    await page.goto("/grievances");
    await expect(page.getByText("You’re not signed in, and you don’t need to be.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    const send = page.getByRole("button", { name: "Send anonymously" });
    await expect(send).toBeDisabled();
    await page.getByRole("group", { name: "Topic" }).getByRole("button", { name: "Facilities" }).click();
    await page.getByRole("textbox", { name: "Your message" }).fill(`The pantry tap leaks ${Date.now()}`);
    await send.click();
    await expect(page.getByRole("status")).toContainText(/Sent\. Thank you for saying it\.[\s\S]*Reference SU-[A-Z0-9]{4}/);
    const reports = page.getByRole("region", { name: "My reports" });
    await expect(reports).toContainText("Facilities · SU-");
    await expect(reports.locator(".su-pill").first()).toHaveText("Sent");
  });

  test("an admin's reply shows on the device that sent the message, and nowhere else", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("speak-in"), "/grievances");
    await expect(page.getByText("Being signed in doesn’t change that.")).toBeVisible();
    const body = `Meeting room AC is too cold ${Date.now()}`;
    await page.getByRole("textbox", { name: "Your message" }).fill(body);
    await page.getByRole("button", { name: "Send anonymously" }).click();
    await expect(page.getByRole("status")).toContainText("Sent. Thank you for saying it.");

    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await signInEmployee(admin, ADMIN_EMAIL, "/");
    const row = (await (await admin.request.get("/api/grievances")).json()).find((g: { body: string }) => g.body === body);
    expect((await admin.request.patch("/api/grievances", { data: { id: row.id, reply: "Facilities will fix it today" } })).status()).toBe(200);
    await page.reload();
    const reports = page.getByRole("region", { name: "My reports" });
    await expect(reports).toContainText(/Admin reply · \w{3} \d{1,2} \w{3}\s*Facilities will fix it today/);
    await admin.goto("/grievances");
    await expect(admin.getByText("Facilities will fix it today")).toHaveCount(0);
    await adminContext.close();
  });

  test("the draft stays on this device until it's sent, with a counter and a gentle tip", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("speak-draft"), "/grievances");
    const box = page.getByRole("textbox", { name: "Your message" });
    await page.getByRole("group", { name: "Topic" }).getByRole("button", { name: "Process" }).click();
    await box.fill("It happened at 3:15 pm");
    await expect(page.getByText("22 / 2000")).toBeVisible();
    await expect(page.getByText("An exact time can point to you.")).toBeVisible();
    await expect(page.getByText(/✓ Draft kept on this/).filter({ visible: true })).toBeVisible();
    await box.fill("It happened one afternoon");
    await expect(page.getByText("An exact time can point to you.")).toHaveCount(0);
    await expect(page.getByText(/✓ Draft kept on this/).filter({ visible: true })).toBeVisible();

    await page.reload();
    await expect(box).toHaveValue("It happened one afternoon");
    await expect(page.getByRole("group", { name: "Topic" }).getByRole("button", { name: "Process" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Send anonymously" }).click();
    await expect(page.getByRole("status")).toContainText("Sent. Thank you for saying it.");
    await page.reload();
    await expect(box).toHaveValue("");
    expect(await page.evaluate(() => localStorage.getItem("inhouse.speakup.draft"))).toBeNull();
  });

  test("signing out removes a saved draft", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("speak-out"), "/grievances");
    await page.getByRole("textbox", { name: "Your message" }).fill("Something private");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("inhouse.speakup.draft"))).not.toBeNull();
    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/account"));
    expect(await page.evaluate(() => localStorage.getItem("inhouse.speakup.draft"))).toBeNull();
  });

  test("Ctrl + Enter sends on a laptop", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard shortcut is for laptops");
    await signInEmployee(page, uniqueEmail("speak-key"), "/grievances");
    await expect(page.getByText("Ctrl + Enter sends")).toBeVisible();
    await page.getByRole("textbox", { name: "Your message" }).fill(`Shortcut ${Date.now()}`);
    await page.getByRole("textbox", { name: "Your message" }).press("Control+Enter");
    await expect(page.getByRole("status")).toContainText("Sent. Thank you for saying it.");
  });

  test("the HR committee is listed, for things that shouldn't wait", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("speak-hr"), "/grievances");
    const hr = page.getByRole("region", { name: "HR committee" });
    await expect(hr).toContainText("Vinitha");
    await expect(hr).toContainText("Rather talk to someone?");
    await expect(page.getByText("HR committee. Talking to them isn’t anonymous; this page is.")).toBeVisible();
  });
});
