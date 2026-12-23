import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee } from "./fixtures";
import { png } from "./images";

// Account (boards AccountDesktop/AccountPhone): your picture, notifications, birthday, links, sign out.
test.describe("Account", () => {
  test("shows your profile, the settings cards and links, and signing out works", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-member"), "/account");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Account-member");
    await expect(page.getByText("Name, team and email come from Zoho People.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Notifications", exact: true })).toContainText("Speak up updates are never sent as notifications.");
    const more = page.getByRole("region", { name: "More" });
    await expect(more.getByRole("link", { name: /^How inhouse works/ })).toHaveAttribute("href", "/help");
    await expect(more.getByRole("link", { name: /^Usual office days/ })).toHaveAttribute("href", "/days");
    await expect(more.getByRole("link", { name: /^Admin app/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("an admin also gets one Admin row", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/account");
    await expect(page.getByRole("link", { name: /^Admin app.*Switch to the admin app/ })).toHaveAttribute("href", "/admin");
  });

  test("Say hi turns on and off with Undo", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-hi"), "/account");
    const hi = page.getByRole("switch", { name: "Say hi" });
    await expect(hi).toHaveAttribute("aria-checked", "false");
    await hi.click();
    await expect(hi).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("People in the office can wave or invite you, and you them. 10 a day.")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(hi).toHaveAttribute("aria-checked", "false");
    await page.reload();
    await expect(page.getByRole("switch", { name: "Say hi" })).toHaveAttribute("aria-checked", "false");
  });

  test("your birthday shows by default, and you can turn it off", async ({ page, browser }) => {
    const me = uniqueEmail("account-bday");
    await signInEmployee(page, me, "/account");
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await signInEmployee(adminPage, ADMIN_EMAIL, "/");
    expect((await adminPage.request.patch("/api/people", { data: { email: me, birthday: "03-14" } })).status()).toBe(200);
    await adminCtx.close();
    await page.reload();
    const show = page.getByRole("switch", { name: "Show my birthday on the Feed" });
    await expect(show).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/14 March .*never the year/)).toBeVisible();
    await show.click();
    await expect(show).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Hidden: no birthday card, and People shows “Hidden”.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("switch", { name: "Show my birthday on the Feed" })).toHaveAttribute("aria-checked", "false");
  });

  test("with no birthday on file, the switch is off and says to ask HR", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-nobday"), "/account");
    const show = page.getByRole("switch", { name: "Show my birthday on the Feed" });
    await expect(show).toBeDisabled();
    await expect(page.getByText("Zoho People has no birthday for you. Ask HR to add it.")).toBeVisible();
  });

  test("pick an avatar, undo it, pick again: it shows in the top bar and stays", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-avatar"), "/account");
    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    const sheet = page.getByRole("dialog", { name: "Your picture" });
    await expect(sheet).toContainText("Everyone at Innovin sees it next to your name.");
    await sheet.getByRole("button", { name: "Avatar 🦊" }).click();
    await expect(page.getByText("Avatar updated")).toBeVisible();
    await expect(page.locator(".ac-pic")).toContainText("🦊");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".ac-pic")).not.toContainText("🦊");

    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    await page.getByRole("dialog", { name: "Your picture" }).getByRole("button", { name: "Avatar 🐳" }).click();
    // Held 5 s, then sent; after a reload the server's copy shows.
    await expect.poll(async () => (await (await page.request.get("/api/account")).json()).pic, { timeout: 10_000 }).toEqual({ kind: "avatar", emoji: "🐳" });
    await page.reload();
    await expect(page.locator(".ac-pic")).toContainText("🐳");
    // The account button (top bar on desktop, Home's header on phones) shows it too.
    await page.goto("/");
    await expect(page.locator('[aria-label="Account menu"]:visible')).toContainText("🐳");
  });

  test("choose a photo, crop it, use it, then remove it", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-photo"), "/account");
    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    await page.getByLabel("Choose a photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png(640, 480) });
    const crop = page.getByRole("dialog", { name: "Move and zoom" });
    await expect(crop).toContainText("Your photo640 × 480");
    await expect(crop).toContainText("Saved as512 × 512");
    await crop.getByRole("slider", { name: "Zoom" }).fill("180");
    await crop.getByRole("button", { name: "Use this photo" }).click();
    await expect(page.getByText(/^Photo updated · \d+ KB/)).toBeVisible();
    await expect(page.locator(".ac-pic img")).toBeVisible();
    await expect.poll(async () => (await (await page.request.get("/api/account")).json()).pic?.kind, { timeout: 10_000 }).toBe("photo");
    const { pic } = await (await page.request.get("/api/account")).json();
    expect((await page.request.get(pic.url)).headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
    await page.reload();
    await expect(page.locator(".ac-pic img")).toHaveAttribute("src", pic.url);

    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    await page.getByRole("dialog", { name: "Your picture" }).getByRole("button", { name: "Remove photo" }).click();
    await expect(page.getByText("Photo removed")).toBeVisible();
    await expect(page.locator(".ac-pic img")).toHaveCount(0);
    // Removing a photo goes back to your own initials colour (worked out from your email).
    await expect.poll(async () => { const a = await (await page.request.get("/api/account")).json(); return a.pic?.kind === "initials" && a.pic.tone === a.defaultTone; }, { timeout: 10_000 }).toBe(true);
    expect((await page.request.get(pic.url)).status()).toBe(404);
  });

  test("Take a photo opens the phone's camera on touch screens only, and goes to the crop", async ({ page }, info) => {
    await signInEmployee(page, uniqueEmail("account-camera"), "/account");
    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    const sheet = page.getByRole("dialog", { name: "Your picture" });
    const take = sheet.getByRole("button", { name: "📷 Take a photo" });
    if (info.project.name !== "mobile") return void (await expect(take).toBeHidden());
    await expect(take).toBeVisible();
    // The file input asks for the front camera, so no camera permission is needed.
    await expect(page.getByLabel("Take a photo")).toHaveAttribute("capture", "user");
    const chooser = page.waitForEvent("filechooser");
    await take.click();
    await (await chooser).setFiles({ name: "selfie.png", mimeType: "image/png", buffer: png(480, 640) });
    await expect(page.getByRole("dialog", { name: "Move and zoom" })).toContainText("Your photo480 × 640");
  });

  test("a file that isn't a photo is refused before anything uploads", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-notphoto"), "/account");
    await page.getByRole("button", { name: "Change your photo or avatar" }).click();
    await page.getByLabel("Choose a photo").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.locator(".ac-error")).toHaveText("That isn't a photo. Try a JPEG or PNG.");
  });
});
