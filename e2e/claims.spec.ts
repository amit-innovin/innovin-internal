import type { Browser, Page } from "@playwright/test";
import { rupees } from "../lib/claims";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Reimbursements: a member claims with the bill attached in three steps; any admin approves or
// rejects (never their own) from the side panel, after a confirm, and marks it paid, one by one or
// several at once; the member's bell says so. Bills are private.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP438CAFWEXHbQSAKmzX8FBxi1QAAAAAElFTkSuQmCC", "base64");
const pngUrl = `data:image/png;base64,${PNG.toString("base64")}`;
const bill = { name: "bill.png", mimeType: "image/png", buffer: PNG };
const nowIST = () => new Date(Date.now() + 5.5 * 3_600_000 - 60_000).toISOString().slice(0, 16);
const dayIST = (daysAgo: number) => new Date(Date.now() + 5.5 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
// Whole paise as text ("834.07"): random so runs don't trip the duplicate check.
const amount = () => (100 + Math.floor(Math.random() * 90_000) / 100).toFixed(2);
const shown = (a: string) => rupees(Math.round(Number(a) * 100));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A person with a name of their own (the sign-in mock names people after the start of their
// email), so rows can be found by name while other tests add claims of their own.
const who = (p: string) => { const seg = `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; return { email: uniqueEmail(seg), seg }; };
const wide = (page: Page) => (page.viewportSize()?.width ?? 1280) >= 1100;

async function person(browser: Browser, email: string, path = "/claims") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, path);
  return { page, close: () => context.close() };
}
const claim = (page: Page, data: Record<string, unknown>) =>
  page.request.post("/api/claims", { data: { action: "create", category: "Travel", purpose: "Cab", amount: amount(), spentAt: nowIST(), bill: { name: "bill.png", dataUrl: pngUrl }, ...data } });
const myClaims = async (page: Page) => (await (await page.request.get("/api/claims")).json()).claims as { id: string; purpose: string; status: string; paidRef: string }[];
const idOf = async (page: Page, purpose: string) => (await myClaims(page)).find((c) => c.purpose === purpose)!.id;

// One of your claims: its card on a phone; on desktop its row is picked and the detail pane returned.
async function mine(page: Page, purpose: string) {
  const item = page.getByRole("list", { name: "Your claims" }).getByRole("listitem").filter({ hasText: purpose });
  if (!wide(page)) return item;
  await item.click();
  const detail = page.getByRole("article");
  await expect(detail).toContainText(purpose);
  return detail;
}
const openNew = (page: Page) => page.getByRole("button", { name: /New claim$/ }).first().click();
const admin = {
  row: (page: Page, rs: string, seg: string) => page.getByRole("button", { name: new RegExp(`^Open ${esc(rs)} claim by ${seg}`, "i") }),
  check: (page: Page, rs: string, seg: string) => page.getByRole("checkbox", { name: new RegExp(`^Select ${esc(rs)} claim by ${seg}`, "i") }),
  panel: (page: Page) => page.getByRole("complementary", { name: /^Claim by/ }),
};

test.describe("Reimbursements", () => {
  test("claim in three steps, bad files caught; an admin approves and pays it after a confirm; the bell and a link open it; the bill stays private", async ({ page, browser }) => {
    const me = who("claimer");
    await signInEmployee(page, me.email, "/claims");
    await expect(page.getByText("No claims yet")).toBeVisible();
    await page.getByRole("button", { name: "New claim", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "New claim" });

    // Step 1, the bill: a wrong type and a PDF over 2 MB are refused before going on.
    const pickBill = sheet.getByLabel("Bill photo or PDF");
    await pickBill.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
    await expect(sheet.getByRole("alert")).toHaveText("Only photos (JPEG, PNG, WebP) or PDFs");
    await pickBill.setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(2_100_000) });
    await expect(sheet.getByRole("alert")).toHaveText("This PDF is 2.1 MB. The limit is 2 MB per file.");
    await pickBill.setInputFiles(bill);

    // Step 2, the details.
    const purpose = uniqueText("Cab to client");
    const rs = amount();
    await sheet.getByRole("textbox", { name: "Amount in rupees" }).fill(rs);
    await sheet.getByRole("button", { name: "Travel" }).click();
    await sheet.getByRole("textbox", { name: "Purpose" }).fill(purpose);
    await sheet.getByRole("button", { name: "Review" }).click();

    // Step 3, check and send.
    await expect(sheet.getByRole("definition").first()).toHaveText(shown(rs));
    await sheet.getByRole("button", { name: "Send for approval" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText("Sent for approval. You can withdraw it until an admin decides.")).toBeVisible();
    const box = await mine(page, purpose);
    await expect(box).toContainText("Waiting");
    await expect(box.getByRole("list", { name: "Progress" })).toContainText("Sent");
    const billHref = await box.getByRole("link", { name: "Bill", exact: true }).getAttribute("href");
    const own = await page.request.get(billHref!);
    expect(own.status()).toBe(200);
    expect(own.headers()["content-type"]).toBe("image/jpeg"); // shrunk on the device

    // Someone else can't open it.
    const other = await person(browser, uniqueEmail("nosy"));
    expect((await other.page.request.get(billHref!)).status()).toBe(404);
    await other.close();

    // An admin sees it in Needs you, opens it in the panel with its bill, and approves after a confirm.
    const a = await person(browser, ADMIN_EMAIL, "/admin");
    await expect(a.page.getByRole("region", { name: "Needs you" })).toContainText(/claims? to review/);
    await a.page.goto("/admin/claims");
    await admin.row(a.page, shown(rs), me.seg).click();
    const panel = admin.panel(a.page);
    await expect(panel).toContainText(purpose);
    await expect(panel.getByRole("img", { name: `Bill for ${shown(rs)}` })).toBeVisible();
    await panel.getByRole("button", { name: /^Approve/ }).click();
    const confirm = a.page.getByRole("dialog");
    await expect(confirm).toContainText(`Approve ${shown(rs)} for`);
    await expect(confirm).toContainText("A claim is decided once. This can't be undone.");
    await confirm.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(confirm).toHaveCount(0);
    await expect(a.page.getByText(`${shown(rs)} approved`)).toBeVisible();

    // Then marks it paid with a reference, also after a confirm.
    await a.page.goto("/admin/claims?show=approved");
    await admin.row(a.page, shown(rs), me.seg).click();
    await admin.panel(a.page).getByLabel("Payment reference (optional)").fill("UTR42");
    await admin.panel(a.page).getByRole("button", { name: "Mark paid", exact: true }).click();
    await expect(confirm).toContainText("Reference UTR42");
    await confirm.getByRole("button", { name: "Mark paid", exact: true }).click();
    await expect(a.page.getByText(`${shown(rs)} marked paid`)).toBeVisible();
    await a.close();

    await page.reload();
    const paid = await mine(page, purpose);
    await expect(paid).toContainText("Paid");
    await expect(paid).toContainText("Ref UTR42");
    await page.goto("/notifications");
    await expect(page.locator(".nt-row").filter({ hasText: /claim was paid/ })).toBeVisible();

    // The bell's link opens that claim: in the pane on desktop, its card highlighted on a phone.
    const id = await idOf(page, purpose);
    await page.goto(`/claims?claim=${id}`);
    if (wide(page)) await expect(page.getByRole("article")).toContainText(purpose);
    else await expect(page.locator(`#claim-${id}`)).toHaveAttribute("data-hl", "");
  });

  test("the draft survives closing; repeats and old dates are flagged; withdraw with Undo; claim again with a fix", async ({ page, browser }) => {
    const me = who("drafter");
    await signInEmployee(page, me.email, "/claims");
    const first = amount();
    expect((await claim(page, { amount: first, purpose: "First cab" })).status()).toBe(201);
    await page.reload();

    await openNew(page);
    const sheet = page.getByRole("dialog", { name: "New claim" });
    await sheet.getByLabel("Bill photo or PDF").setInputFiles(bill);
    await sheet.getByRole("textbox", { name: "Amount in rupees" }).fill(first);
    await sheet.getByRole("button", { name: "Travel" }).click();
    const purpose = uniqueText("Second cab");
    await sheet.getByRole("textbox", { name: "Purpose" }).fill(purpose);
    await expect(sheet.getByText("Looks like one you already sent:")).toBeVisible();

    // Closing keeps what was typed.
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toHaveCount(0);
    await openNew(page);
    await expect(sheet.getByRole("textbox", { name: "Amount in rupees" })).toHaveValue(first);
    await expect(sheet.getByRole("textbox", { name: "Purpose" })).toHaveValue(purpose);

    // Older than 90 days can't go on.
    await sheet.getByRole("button", { name: "Pick a date" }).click();
    await sheet.getByLabel("Day you spent it").fill(dayIST(120));
    await expect(sheet.getByText(/Claims must be within 90 days of spending/)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Review" })).toBeDisabled();
    await sheet.getByRole("button", { name: "Today" }).click();
    await sheet.getByRole("button", { name: "Review" }).click();
    await sheet.getByRole("button", { name: "Send anyway" }).click();
    await expect(sheet).toHaveCount(0);

    // Withdraw: it leaves the list (as on the boards) and, on desktop, the claim beside it opens.
    // Undo: nothing is sent, and it comes back, open again.
    const item = page.getByRole("list", { name: "Your claims" }).getByRole("listitem", { name: new RegExp(esc(purpose)) });
    let box = await mine(page, purpose);
    await box.getByRole("button", { name: "Withdraw" }).click();
    await expect(item).toHaveCount(0);
    if (wide(page)) await expect(page.getByRole("article")).toContainText("First cab");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(item).toHaveCount(1);
    if (wide(page)) await expect(page.getByRole("article")).toContainText(purpose);
    await page.reload();
    box = await mine(page, purpose);
    await expect(box).toContainText("Waiting");

    // Withdraw for real: sent once the Undo runs out, and it stays out of the list.
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/claims") && r.request().method() === "POST" && r.request().postData()?.includes("withdraw") === true);
    await box.getByRole("button", { name: "Withdraw" }).click();
    expect((await sent).ok()).toBe(true);
    expect((await myClaims(page)).find((c) => c.purpose === purpose)?.status).toBe("withdrawn");
    await page.reload();
    await expect(page.getByRole("list", { name: "Your claims" })).toContainText("First cab");
    await expect(item).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Show" }).getByRole("button")).toHaveText(["All", "Waiting", "Paid", "Not approved"]);

    // An old link to it just shows the list and drops the link.
    const goneId = await idOf(page, purpose);
    await page.goto(`/claims?claim=${goneId}`);
    await expect(page).not.toHaveURL(/claim=/);
    await expect(page.getByRole("list", { name: "Your claims" })).toContainText("First cab");

    // Not approved: the reason shows, and "Claim again with a fix" brings the details back.
    const firstId = await idOf(page, "First cab");
    const a = await person(browser, ADMIN_EMAIL, "/admin");
    expect((await a.page.request.post("/api/admin/claims", { data: { action: "reject", id: firstId, reason: "No bill for the return trip" } })).ok()).toBe(true);
    await a.close();
    await page.goto("/claims?show=rejected");
    box = await mine(page, "First cab");
    await expect(box).toContainText("Not approved");
    await expect(box).toContainText("Reason: No bill for the return trip");
    await box.getByRole("button", { name: "Claim again with a fix" }).click();
    await sheet.getByLabel("Bill photo or PDF").setInputFiles(bill);
    expect(Number(await sheet.getByRole("textbox", { name: "Amount in rupees" }).inputValue())).toBe(Number(first));
    await expect(sheet.getByRole("textbox", { name: "Purpose" })).toHaveValue("First cab");
    await expect(sheet.getByRole("button", { name: "Travel" })).toHaveAttribute("aria-pressed", "true");
  });

  test("admin: your own claim has no actions, repeats are flagged, keys move without firing while typing, and several claims are approved and paid at once", async ({ page, browser }) => {
    const p1 = who("repeater"), p2 = who("bulker");
    const one = await person(browser, p1.email);
    const rep = amount();
    expect((await claim(one.page, { amount: rep, purpose: "Lunch" })).status()).toBe(201);
    expect((await claim(one.page, { amount: rep, purpose: "Lunch again", confirmDuplicate: true })).status()).toBe(201);
    await one.close();
    const two = await person(browser, p2.email);
    const b1 = amount(), b2 = amount();
    expect((await claim(two.page, { amount: b1, purpose: "Bulk one" })).status()).toBe(201);
    expect((await claim(two.page, { amount: b2, purpose: "Bulk two" })).status()).toBe(201);

    await signInEmployee(page, ADMIN_EMAIL, "/admin/claims");
    const ownRs = amount();
    expect((await claim(page, { amount: ownRs, purpose: "Admin's own cab" })).status()).toBe(201);
    await page.reload();

    // Your own claim: tagged, never selectable, and no decision in the panel.
    const ownRow = admin.row(page, shown(ownRs), "admin");
    await expect(ownRow).toContainText("You");
    await expect(admin.check(page, shown(ownRs), "admin")).toHaveCount(0);
    await ownRow.click();
    await expect(admin.panel(page)).toContainText("This is your own claim, so another admin decides it.");
    await expect(admin.panel(page).getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await admin.panel(page).getByRole("button", { name: "Close" }).click();

    // A possible repeat: tagged in the list, explained in the panel.
    const repRow = admin.row(page, shown(rep), p1.seg).first();
    await expect(repRow).toContainText("Possible repeat");
    await repRow.click();
    const panel = admin.panel(page);
    await expect(panel.getByRole("note")).toContainText("Possible repeat:");
    await expect(panel.getByRole("button", { name: "Open it" })).toBeVisible();

    // Typing a reason never fires the keys; r only opens the reason, Esc closes it.
    const at = page.url();
    await page.keyboard.press("r");
    const reason = panel.getByLabel("Why is it rejected?");
    await expect(reason).toBeFocused();
    await page.keyboard.type("jak note");
    await expect(reason).toHaveValue("jak note");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(page.url()).toBe(at);
    await page.keyboard.press("Escape");
    await expect(reason).toHaveCount(0);

    // j / k move between claims.
    const [n, total] = (await panel.getByText(/^\d+ of \d+$/).textContent())!.split(" of ").map(Number);
    const [there, back] = n < total ? ["j", "k"] : ["k", "j"];
    await page.keyboard.press(there);
    await expect(panel.getByText(/^\d+ of \d+$/)).toHaveText(`${there === "j" ? n + 1 : n - 1} of ${total}`);
    await page.keyboard.press(back);
    await expect(panel.getByText(/^\d+ of \d+$/)).toHaveText(`${n} of ${total}`);
    await expect(page).toHaveURL(at);

    // Several at once: approve two, then pay both with one reference.
    await page.goto("/admin/claims");
    await admin.check(page, shown(b1), p2.seg).check();
    await admin.check(page, shown(b2), p2.seg).check();
    const bulk = page.getByRole("region", { name: "Selected claims" });
    await expect(bulk).toContainText("2 selected");
    await bulk.getByRole("button", { name: "Approve 2…" }).click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toContainText("Approve 2 claims");
    await expect(confirm.getByRole("list", { name: "Claims" }).getByRole("listitem")).toHaveCount(2);
    await confirm.getByRole("button", { name: "Approve 2" }).click();
    await expect(page.getByText(/approved · 2 claims/)).toBeVisible();

    await page.goto("/admin/claims?show=approved");
    await admin.check(page, shown(b1), p2.seg).check();
    await admin.check(page, shown(b2), p2.seg).check();
    await bulk.getByLabel("Payment reference for all selected").fill("UTR-BULK");
    await bulk.getByRole("button", { name: "Mark 2 paid…" }).click();
    await expect(confirm).toContainText("Reference UTR-BULK on all 2");
    await confirm.getByRole("button", { name: "Mark 2 paid" }).click();
    await expect(page.getByText(/marked paid · 2 claims/)).toBeVisible();

    const paid = (await myClaims(two.page)).filter((c) => c.purpose.startsWith("Bulk"));
    expect(paid.map((c) => [c.status, c.paidRef])).toEqual([["paid", "UTR-BULK"], ["paid", "UTR-BULK"]]);
    await two.close();
  });

  test("checks amounts, dates, files and duplicates; admins never decide their own claim, alone or in bulk; CSV export", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("claimrules"), "/claims");
    const future = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 16);
    expect((await claim(page, { amount: "0" })).status()).toBe(400);
    expect((await claim(page, { amount: "12.345" })).status()).toBe(400);
    expect((await claim(page, { spentAt: future })).status()).toBe(400);
    expect((await claim(page, { bill: undefined })).status()).toBe(400);
    expect((await claim(page, { bill: { name: "x.gif", dataUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } })).status()).toBe(400);
    expect((await claim(page, { bill: { name: "fake.pdf", dataUrl: pngUrl.replace("image/png", "application/pdf") } })).status()).toBe(400);

    const same = { amount: "321.50", spentAt: nowIST(), purpose: "=HYPERLINK(\"x\")" };
    expect((await claim(page, same)).status()).toBe(201);
    const dup = await claim(page, same);
    expect(dup.status()).toBe(409);
    expect((await dup.json()).duplicate).toBe(true);
    expect((await claim(page, { ...same, confirmDuplicate: true })).status()).toBe(201);
    const list = await myClaims(page);
    expect((await page.request.post("/api/admin/claims", { data: { action: "approve", id: list[0].id } })).status()).toBe(401);
    expect((await page.request.post("/api/admin/claims", { data: { action: "approve", ids: [list[0].id] } })).status()).toBe(401);

    const a = await person(browser, ADMIN_EMAIL, "/admin/claims");
    const post = (data: Record<string, unknown>) => a.page.request.post("/api/admin/claims", { data });
    expect((await post({ action: "reject", id: list[0].id })).status()).toBe(400);
    expect((await post({ action: "paid", id: list[0].id })).status()).toBe(409);
    expect((await post({ action: "approve", id: list[0].id })).ok()).toBe(true);
    expect((await post({ action: "approve", id: list[0].id })).status()).toBe(409);
    expect((await post({ action: "reject", id: list[1].id, reason: "Duplicate" })).ok()).toBe(true);

    expect((await claim(a.page, {})).status()).toBe(201);
    const adminsOwn = (await myClaims(a.page))[0];
    expect((await post({ action: "approve", id: adminsOwn.id })).status()).toBe(403);

    // Bulk: each claim is checked on its own; what can't be done is reported, never hidden.
    const fresh = uniqueText("Bulk fresh");
    expect((await claim(page, { purpose: fresh })).status()).toBe(201);
    const freshId = await idOf(page, fresh);
    const res = await post({ action: "approve", ids: [freshId, list[0].id, adminsOwn.id, "nope", freshId] });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.done).toBe(1);
    expect(body.skipped).toEqual([
      { id: list[0].id, why: "someone already changed it" },
      { id: adminsOwn.id, why: "your own claim" },
      { id: "nope", why: "not found" },
    ]);
    expect(body.message).toMatch(/approved · 1 claim · 3 skipped$/);
    const none = await post({ action: "approve", ids: [freshId] });
    expect(none.status()).toBe(409);
    expect((await none.json()).error).toBe("Nothing approved: someone already changed it");
    expect((await post({ action: "paid", ids: [freshId], paidRef: "R1" })).ok()).toBe(true);
    expect((await post({ action: "approve", ids: [] })).status()).toBe(400);
    expect((await post({ action: "approve", ids: [""] })).status()).toBe(400);
    expect((await post({ action: "approve", ids: Array.from({ length: 51 }, (_, i) => `id${i}`) })).status()).toBe(400);
    expect((await post({ action: "reject", ids: [freshId], reason: "x" })).status()).toBe(400);
    expect((await post({ action: "paid", ids: [freshId], paidRef: "x".repeat(81) })).status()).toBe(400);

    const csv = await a.page.request.get(`/api/admin/claims?format=csv&month=${nowIST().slice(0, 7)}`);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(text).toContain(`"321.50"`);
    await a.close();
  });
});
