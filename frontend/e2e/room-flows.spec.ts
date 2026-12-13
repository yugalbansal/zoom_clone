import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Meeting-room flows from the bug batch: waiting-room admission,
 * exit screens, breakout invitations, the hand queue, settings
 * persistence, and the device test page.
 */

async function wakeChrome(page: Page) {
  await page.mouse.move(220, 220);
  await page.mouse.move(340, 280);
  await page.waitForTimeout(150);
}

async function startHostedMeeting(browser: Browser) {
  const hostContext = await browser.newContext();
  const host = await hostContext.newPage();
  await host.goto("/dashboard");
  const newMeeting = host.getByRole("button", { name: "New Meeting" });
  await expect(newMeeting).toBeVisible({ timeout: 30_000 });
  await newMeeting.click();
  await expect(host).toHaveURL(/\/(?:s|meeting)\/\d{11}/, { timeout: 20_000 });
  const code = host.url().match(/\/(?:s|meeting)\/(\d{11})/)?.[1]!;
  if (host.url().includes("/s/")) {
    await host.getByRole("button", { name: /join from browser/i }).first().click();
    await expect(host).toHaveURL(new RegExp(`/meeting/${code}`), { timeout: 20_000 });
  }
  await wakeChrome(host);
  await host.getByRole("button", { name: "Meeting information" }).click();
  const inviteHref = await host.locator(`a[href*="/j/${code}"]`).first().getAttribute("href");
  expect(inviteHref).toBeTruthy();
  await host.keyboard.press("Escape");
  return { host, hostContext, code, inviteHref: inviteHref! };
}

async function joinAsGuest(browser: Browser, inviteHref: string, name: string) {
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(inviteHref);
  await guest.getByLabel(/your name/i).fill(name);
  await guest.getByRole("button", { name: /^join$/i }).click();
  return { guest, context };
}

test("waiting-room admission clears the waiting banner", async ({ browser }) => {
  test.setTimeout(150_000);
  const { host, hostContext, code, inviteHref } = await startHostedMeeting(browser);

  // Host turns the waiting room on from Host tools.
  await host.getByRole("button", { name: /more/i }).first().click();
  await host.getByRole("button", { name: /host tools/i }).first().click();
  const waitingToggle = host.getByRole("switch", { name: /waiting room/i }).first();
  await expect(waitingToggle).toBeVisible({ timeout: 10_000 });
  if ((await waitingToggle.getAttribute("aria-checked")) !== "true") {
    await waitingToggle.click();
    await expect(waitingToggle).toHaveAttribute("aria-checked", "true");
  }
  await host.getByRole("button", { name: /close host tools/i }).click();

  const { guest, context } = await joinAsGuest(browser, inviteHref, "Waiting Guest");
  await expect(guest.getByText(/waiting room|host to admit/i).first()).toBeVisible({ timeout: 20_000 });

  await expect(host.getByText(/waiting/i).first()).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: /^admit/i }).first().click();

  await expect(guest).toHaveURL(new RegExp(`/meeting/${code}`), { timeout: 20_000 });
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });
  // The stale "You are in the waiting room" banner must be gone.
  await expect(guest.getByText("You are in the waiting room")).toHaveCount(0);

  await context.close();
  await hostContext.close();
});

test("leaving shows an exit screen with rejoin", async ({ browser }) => {
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const { guest, context } = await joinAsGuest(browser, inviteHref, "Leaving Guest");
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });

  await wakeChrome(guest);
  await guest.getByRole("button", { name: /^leave/i }).first().click();
  await expect(guest.getByText(/you left the meeting/i)).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByRole("button", { name: /rejoin/i })).toBeVisible();
  await expect(guest.getByRole("button", { name: /back to home|home/i }).first()).toBeVisible();

  await context.close();
  await hostContext.close();
});

test("host ending shows the host-ended exit screen", async ({ browser }) => {
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const { guest, context } = await joinAsGuest(browser, inviteHref, "Ended Guest");
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });

  await wakeChrome(host);
  await host.getByRole("button", { name: /^end/i }).first().click();
  await host.getByRole("button", { name: /end meeting for all/i }).click();

  await expect(guest.getByText(/host ended the meeting/i)).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByRole("button", { name: /rejoin/i })).toHaveCount(0);

  await context.close();
  await hostContext.close();
});

test("raised hand reaches the host queue and host can lower it", async ({ browser }) => {
  test.setTimeout(150_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const { guest, context } = await joinAsGuest(browser, inviteHref, "Hand Guest");
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });

  await guest.keyboard.press("Alt+y");
  await expect(host.getByText(/raised their hand|Hand Guest/i).first()).toBeVisible({ timeout: 15_000 });

  await wakeChrome(host);
  await host.getByRole("button", { name: /participants/i }).first().click();
  await expect(host.getByRole("button", { name: /clear all feedback/i })).toBeVisible({ timeout: 10_000 });
  await host.getByRole("button", { name: /more options for hand guest/i }).click();
  await host.getByRole("menuitem", { name: /lower hand/i }).click();

  await expect(guest.getByRole("button", { name: /raise hand/i }).first()).toBeVisible({ timeout: 10_000 });

  await context.close();
  await hostContext.close();
});

test("breakout assignment arrives as an invitation", async ({ browser }) => {
  test.setTimeout(150_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const { guest, context } = await joinAsGuest(browser, inviteHref, "Breakout Guest");
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });

  await wakeChrome(host);
  await host.getByRole("button", { name: /more/i }).first().click();
  await host.getByRole("button", { name: /breakout rooms/i }).first().click();
  await host.getByRole("button", { name: /open all rooms/i }).click();

  await expect(guest.getByText(/breakout|invited/i).first()).toBeVisible({ timeout: 15_000 });
  await wakeChrome(guest);
  await guest.getByRole("button", { name: /^join$/i }).first().click();
  await expect(guest.getByText(/you are in|room 1/i).first()).toBeVisible({ timeout: 15_000 });

  await context.close();
  await hostContext.close();
});

test("settings toggle persists after reload", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText(/upcoming/i).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/settings?tab=meeting");
  const toggle = page.getByRole("switch", { name: /waiting room/i }).first();
  await expect(toggle).toBeVisible();
  const before = await toggle.getAttribute("aria-checked");
  await toggle.click();
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 10_000 });
  await page.reload();
  const after = await page.getByRole("switch", { name: /waiting room/i }).first().getAttribute("aria-checked");
  expect(after).not.toBe(before);
  // Restore the default for other tests.
  await page.getByRole("switch", { name: /waiting room/i }).first().click();
});

test("device test page works with fake media", async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByRole("button", { name: /test|start|preview/i }).first()).toBeVisible();
  const startButton = page.getByRole("button", { name: /start|preview|test camera/i }).first();
  if (await startButton.isVisible().catch(() => false)) {
    await startButton.click();
  }
  await expect(page.locator("video").first()).toBeVisible({ timeout: 15_000 });
});
