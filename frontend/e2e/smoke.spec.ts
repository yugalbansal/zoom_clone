import { expect, test } from "@playwright/test";

test("landing page loads and offers sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /sign in/i }).first()).toBeVisible();
});

test("new visitor is signed in automatically and reaches the dashboard", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /new meeting|host/i }).first()).toBeVisible();
  await expect(page.getByText(/upcoming/i).first()).toBeVisible();
});

test("schedule form creates a meeting that appears in Upcoming", async ({ page }) => {
  await page.goto("/meeting/schedule");
  const title = `E2E planning ${Date.now()}`;
  await page.getByLabel(/topic|title/i).first().fill(title);
  await page.getByRole("button", { name: /save|schedule/i }).first().click();
  await expect(page.getByText(/scheduled|copy invite/i).first()).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(title)).toBeVisible();
});

test("join page rejects an unknown meeting ID clearly", async ({ page }) => {
  await page.goto("/join");
  await page.getByLabel(/meeting id/i).fill("999 9999 9999");
  await page.getByRole("button", { name: /^join$/i }).click();
  await expect(page.getByText(/meeting not found/i)).toBeVisible();
});

test("two browsers meet: host starts, guest joins, chat crosses", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  await host.goto("/dashboard");
  await host.getByRole("button", { name: "New Meeting" }).click();
  await expect(host).toHaveURL(/\/(?:s|meeting)\/\d{11}/, { timeout: 20_000 });
  const code = host.url().match(/\/(?:s|meeting)\/(\d{11})/)?.[1];
  if (host.url().includes("/s/")) {
    await host.getByRole("button", { name: /join from browser/i }).first().click();
    await expect(host).toHaveURL(new RegExp(`/meeting/${code}`), { timeout: 20_000 });
  }
  expect(code).toBeTruthy();

  // Instant meetings carry a passcode; the guest uses the host's
  // invite link (which embeds the passcode token) like a real invitee.
  await host.getByRole("button", { name: "Meeting information" }).click();
  const inviteHref = await host.locator(`a[href*="/j/${code}"]`).first().getAttribute("href");
  expect(inviteHref).toBeTruthy();
  await guest.goto(inviteHref!);
  await guest.getByLabel(/your name/i).fill("E2E Guest");
  await guest.getByRole("button", { name: /^join$/i }).click();
  await expect(guest).toHaveURL(new RegExp(`/meeting/${code}`), { timeout: 20_000 });

  await host.getByRole("button", { name: /chat/i }).first().click();
  await host.getByPlaceholder(/type a message|message/i).fill("hello from host");
  await host.keyboard.press("Enter");
  await guest.getByRole("button", { name: /chat/i }).first().click();
  await expect(guest.getByText("hello from host")).toBeVisible({ timeout: 15_000 });

  await hostContext.close();
  await guestContext.close();
});
