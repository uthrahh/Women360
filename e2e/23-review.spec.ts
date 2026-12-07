import { expect, expectNoHorizontalScroll, test, waitForApp } from "./fixtures";

// The product review pass: what a careful buyer, the founder and a competitor would each test first. A dropped connection says so in
// plain words; the app can be locked with a PIN on a shared device; a very hard day surfaces a person to call; an appointment summary
// comes from her own logs; and a shared link to the site has a proper preview.

test.describe("a dropped connection", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signing in while the server can't be reached says so plainly, never a technical error", async ({ page, problems }) => {
    await page.route("**/api/v1/auth/login", (route) => route.abort("connectionrefused"));
    await page.goto("/login");
    await page.getByLabel("Email").fill("someone@example.com");
    await page.getByLabel("Password", { exact: true }).fill("a-long-enough-password");
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page.getByText(/Women360 can't be reached right now/)).toBeVisible();
    await expect(page.getByText(/Failed to fetch|TypeError|NetworkError/)).toHaveCount(0);
    // What she typed is still there to try again.
    await expect(page.getByLabel("Email")).toHaveValue("someone@example.com");
    problems.length = 0; // the refused requests themselves are logged by the browser; they are expected
  });
});

test.describe("app lock", () => {
  test("a PIN set on this device locks the app on opening, and the right PIN opens it", async ({ page }) => {
    await page.goto("/app/settings?tab=features");
    await waitForApp(page);
    await page.getByRole("switch", { name: "Lock with a PIN on this device" }).click();
    const dialog = page.getByRole("dialog", { name: "Set a PIN" });
    await dialog.getByLabel(/^New PIN/).fill("4826");
    await dialog.getByLabel("The same PIN again").fill("4862");
    await dialog.getByRole("button", { name: "Turn on the lock" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("The two PINs don't match.");
    await dialog.getByLabel("The same PIN again").fill("4826");
    await dialog.getByRole("button", { name: "Turn on the lock" }).click();
    await expect(page.getByText("Women360 will ask for your PIN on this device")).toBeVisible();

    await page.goto("/app/dashboard");
    await expect(page.getByRole("heading", { name: "Women360 is locked" })).toBeVisible();
    // Nothing of hers is on screen behind the lock.
    await expect(page.getByRole("heading", { name: "To do today" })).toHaveCount(0);
    await page.getByLabel("Your PIN").fill("1111");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert")).toContainText("4 tries left");
    await page.getByLabel("Your PIN").fill("4826");
    await page.getByRole("button", { name: "Unlock" }).click();
    await waitForApp(page);
    await expect(page.getByRole("heading", { name: "To do today" })).toBeVisible();

    // Turning it off needs the PIN.
    await page.goto("/app/settings?tab=features");
    await page.getByLabel("Your PIN").fill("4826");
    await page.getByRole("button", { name: "Unlock" }).click();
    await waitForApp(page);
    await page.getByRole("switch", { name: "Lock with a PIN on this device" }).click();
    const off = page.getByRole("dialog", { name: "Turn off the PIN lock" });
    await off.getByLabel("Your PIN").fill("4826");
    await off.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText("The PIN lock is off")).toBeVisible();
    await page.reload();
    await waitForApp(page);
    await expect(page.getByRole("heading", { name: "Women360 is locked" })).toHaveCount(0);
  });
});

test.describe("a very hard day", () => {
  test("logging that she is struggling shows a person to call, with real phone links", async ({ page }) => {
    await page.goto("/app/wellbeing");
    await waitForApp(page);
    await expect(page.getByRole("heading", { name: "If today feels very hard" })).toHaveCount(0);
    await page.getByRole("button", { name: "Struggling" }).click();
    await page.getByRole("button", { name: "Save today" }).click();
    await expect(page.getByText("Saved for today")).toBeVisible();
    const card = page.getByRole("region", { name: "If today feels very hard" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: /Call Tele-MANAS/ })).toHaveAttribute("href", "tel:14416");
    await expect(card.getByRole("link", { name: /112/ }).first()).toHaveAttribute("href", "tel:112");
    await expectNoHorizontalScroll(page);
  });
});

test.describe("for my appointment", () => {
  test("gathers her own logs into a summary she can add questions to", async ({ page }) => {
    await page.goto("/app/health?tab=appointments");
    await waitForApp(page);
    await page.getByRole("button", { name: "For my appointment" }).click();
    const dialog = page.getByRole("dialog", { name: "For my appointment" });
    await expect(dialog.getByText("Nothing here is a diagnosis.", { exact: false })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Copy as text" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save as PDF" })).toBeVisible();
    await dialog.getByLabel(/Questions I want to ask/).fill("Is my sleep enough?");
    await expectNoHorizontalScroll(page);
  });
});

test.describe("sharing a link to Women360", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("has a title, description and preview image", async ({ page, request }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Women360/);
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(image).toMatch(/\/og\.png$/);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /.{40,}/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    const png = await request.get("/og.png");
    expect(png.status()).toBe(200);
    expect(png.headers()["content-type"]).toContain("image/png");
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  });
});
