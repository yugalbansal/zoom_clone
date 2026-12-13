import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * SFU media matrix: proves audio AND video bytes flow between every
 * pair of participants through the LiveKit SFU (6 participants),
 * plus the SFU-specific behaviours: late camera publish, screen
 * share, server-enforced mute-all, removal, breakout room moves,
 * waiting-room media gating, and reconnect recovery.
 *
 * Requires a local livekit-server (devkey/devsecret, RTC TCP 7881)
 * and backend/frontend built with the LIVEKIT_* / NEXT_PUBLIC_LIVEKIT_URL
 * variables pointing at it. The sandbox blocks UDP, so media rides
 * LiveKit's ICE-TCP path on localhost — the same transport class
 * restrictive networks fall back to.
 */

interface PairStats {
  inAudio: number;
  inVideo: number;
  outAudio: number;
  outVideo: number;
}

const AUDIO_MIN = 5_000;
const VIDEO_MIN = 20_000;

async function makeContext(browser: Browser, options?: { delayCameraMs?: number }): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addInitScript((delayMs) => {
    localStorage.setItem("sfu-test-hooks", "1");
    if (delayMs > 0) {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        await new Promise(resolve => setTimeout(resolve, delayMs));
        return original(constraints);
      };
    }
  }, options?.delayCameraMs ?? 0);
  return context;
}

async function wakeChrome(page: Page) {
  await page.mouse.move(220, 220);
  await page.mouse.move(340, 280);
  await page.waitForTimeout(150);
}

async function startHostedMeeting(browser: Browser) {
  const hostContext = await makeContext(browser);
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

async function joinAsGuest(browser: Browser, inviteHref: string, name: string, options?: { delayCameraMs?: number }) {
  const context = await makeContext(browser, options);
  const guest = await context.newPage();
  await guest.goto(inviteHref);
  await guest.getByLabel(/your name/i).fill(name);
  await guest.getByRole("button", { name: /^join$/i }).click();
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 30_000 });
  return { guest, context };
}

async function sfuStats(page: Page): Promise<Record<string, PairStats>> {
  return page.evaluate(async () => {
    const hooks = (window as unknown as { __sfuTest?: { stats: () => Promise<Record<string, PairStats>> } }).__sfuTest;
    if (!hooks) throw new Error("sfu test hooks missing");
    return hooks.stats();
  });
}

async function selfPeerId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const hooks = (window as unknown as { __sfuTest?: { selfPeerId: () => string } }).__sfuTest;
    if (!hooks) throw new Error("sfu test hooks missing");
    return hooks.selfPeerId();
  });
}

async function roomState(page: Page): Promise<string> {
  return page.evaluate(() => {
    const hooks = (window as unknown as { __sfuTest?: { roomState: () => string } }).__sfuTest;
    return hooks?.roomState() ?? "missing";
  });
}

interface Participant {
  name: string;
  page: Page;
  peerId: string;
}

async function participantsOf(entries: { name: string; page: Page }[]): Promise<Participant[]> {
  const participants: Participant[] = [];
  for (const entry of entries) {
    await expect.poll(async () => selfPeerId(entry.page).catch(() => ""), { timeout: 20_000 }).not.toBe("");
    await expect.poll(async () => roomState(entry.page), { timeout: 30_000 }).toBe("connected");
    participants.push({ name: entry.name, page: entry.page, peerId: await selfPeerId(entry.page) });
  }
  return participants;
}

/** Direction X->Y is proven by Y's inbound bytes from X. */
async function directionBytes(participants: Participant[]): Promise<Record<string, { audio: number; video: number }>> {
  const result: Record<string, { audio: number; video: number }> = {};
  for (const receiver of participants) {
    const stats = await sfuStats(receiver.page);
    for (const sender of participants) {
      if (sender === receiver) continue;
      const pair = stats[sender.peerId];
      result[`${sender.name}->${receiver.name}`] = {
        audio: pair?.inAudio ?? 0,
        video: pair?.inVideo ?? 0,
      };
    }
  }
  return result;
}

async function waitForFullMatrix(participants: Participant[], timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last: Record<string, { audio: number; video: number }> = {};
  while (Date.now() < deadline) {
    last = await directionBytes(participants);
    if (Object.values(last).every(item => item.audio > AUDIO_MIN && item.video > VIDEO_MIN)) return last;
    await participants[0].page.waitForTimeout(1_000);
  }
  throw new Error(`matrix incomplete after ${timeoutMs}ms: ${JSON.stringify(last)}`);
}

function recordMatrix(label: string, matrix: Record<string, { audio: number; video: number }>) {
  const dir = join(process.cwd(), "test-results");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `sfu-matrix-${label}.json`), JSON.stringify(matrix, null, 2));
}

test("4-peer SFU matrix: every participant receives audio and video from every other", async ({ browser }) => {
  test.setTimeout(300_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const guests = [];
  for (const name of ["Guest B", "Guest C", "Guest D"]) {
    guests.push(await joinAsGuest(browser, inviteHref, name));
  }
  const participants = await participantsOf([
    { name: "A", page: host },
    ...guests.map((guest, index) => ({ name: String.fromCharCode(66 + index), page: guest.guest })),
  ]);
  const matrix = await waitForFullMatrix(participants, 150_000);
  recordMatrix("4peer", matrix);
  expect(Object.keys(matrix)).toHaveLength(12);
  for (const [direction, bytes] of Object.entries(matrix)) {
    expect(bytes.audio, `${direction} audio`).toBeGreaterThan(AUDIO_MIN);
    expect(bytes.video, `${direction} video`).toBeGreaterThan(VIDEO_MIN);
  }
  for (const guest of guests) await guest.context.close();
  await hostContext.close();
});

test("late camera publish still reaches everyone", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const c = await joinAsGuest(browser, inviteHref, "Guest C", { delayCameraMs: 5_000 });
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
    { name: "C", page: c.guest },
  ]);
  const matrix = await waitForFullMatrix(participants, 90_000);
  recordMatrix("late-camera", matrix);
  expect(matrix["C->A"].video).toBeGreaterThan(VIDEO_MIN);
  expect(matrix["C->B"].video).toBeGreaterThan(VIDEO_MIN);
  await b.context.close();
  await c.context.close();
  await hostContext.close();
});

test("screen share is received by other participants", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
  ]);
  await waitForFullMatrix(participants, 90_000);
  const before = await directionBytes(participants);
  await wakeChrome(host);
  await host.getByRole("button", { name: /share/i }).first().click();
  await expect(b.guest.getByText(/is sharing/i).first()).toBeVisible({ timeout: 30_000 });
  await host.waitForTimeout(5_000);
  const after = await directionBytes(participants);
  expect(after["A->B"].video - before["A->B"].video).toBeGreaterThan(VIDEO_MIN);
  // Bytes alone do not prove the share renders: the black-screen bug
  // had the tile bound to the camera track / an adaptiveStream-paused
  // track. The sharing tile's <video> must hold real frames and its
  // clock must advance.
  const shareFrames = async () => b.guest.evaluate(() => {
    const videos = Array.from(document.querySelectorAll("video"));
    const sharing = videos.find(video => video.videoWidth > 0 && video.readyState >= 2);
    return sharing ? { width: sharing.videoWidth, time: sharing.currentTime } : null;
  });
  await expect.poll(async () => (await shareFrames())?.width ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  const firstFrame = await shareFrames();
  await b.guest.waitForTimeout(2_000);
  const laterFrame = await shareFrames();
  expect(laterFrame?.time ?? 0).toBeGreaterThan(firstFrame?.time ?? 0);
  // Stop and re-share: the republished track must render again.
  await host.getByRole("button", { name: /stop sharing/i }).first().click();
  await host.waitForTimeout(2_000);
  await host.getByRole("button", { name: /share/i }).first().click();
  await expect.poll(async () => (await shareFrames())?.width ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await b.context.close();
  await hostContext.close();
});

test("host mute-all is enforced at the SFU", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
  ]);
  await waitForFullMatrix(participants, 90_000);

  await wakeChrome(host);
  await host.getByRole("button", { name: /more/i }).first().click();
  await host.getByRole("button", { name: /host tools/i }).first().click();
  await host.getByRole("button", { name: /mute all participants/i }).click();
  await expect(b.guest.getByRole("button", { name: /unmute/i }).first()).toBeVisible({ timeout: 15_000 });

  // The guest's published audio stops at the SFU: outbound audio
  // bytes stall even though their microphone device is still live.
  await b.guest.waitForTimeout(2_000);
  const first = (await sfuStats(b.guest)).__self;
  await b.guest.waitForTimeout(4_000);
  const second = (await sfuStats(b.guest)).__self;
  recordMatrix("mute-all", {
    "B outbound audio delta": { audio: second.outAudio - first.outAudio, video: second.outVideo - first.outVideo },
  });
  expect(second.outAudio - first.outAudio).toBeLessThan(2_000);
  await b.context.close();
  await hostContext.close();
});

test("removed participant is disconnected and cannot get a new token", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, code, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const c = await joinAsGuest(browser, inviteHref, "Guest C");
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
    { name: "C", page: c.guest },
  ]);
  await waitForFullMatrix(participants, 90_000);

  await wakeChrome(host);
  await host.getByRole("button", { name: /participants/i }).first().click();
  await host.getByRole("button", { name: "Remove Guest B" }).click();
  await expect(b.guest.getByText(/removed/i).first()).toBeVisible({ timeout: 20_000 });

  const tokenStatus = await b.guest.evaluate(async (meetingCode) => {
    const response = await fetch("http://localhost:8000/api/rtc/token", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: meetingCode }),
    });
    return response.status;
  }, code);
  expect(tokenStatus).toBe(403);

  // C no longer receives B (B is gone from C's SFU room).
  await c.guest.waitForTimeout(2_000);
  const stats = await sfuStats(c.guest);
  expect(stats[participants[1].peerId]).toBeUndefined();
  await b.context.close();
  await c.context.close();
  await hostContext.close();
});

test("breakout move switches media to the breakout SFU room", async ({ browser }) => {
  test.setTimeout(300_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const c = await joinAsGuest(browser, inviteHref, "Guest C");
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
    { name: "C", page: c.guest },
  ]);
  await waitForFullMatrix(participants, 90_000);

  await wakeChrome(host);
  await host.getByRole("button", { name: /more/i }).first().click();
  await host.getByRole("button", { name: /breakout rooms/i }).first().click();
  await host.getByLabel("Room for Guest B").selectOption("1");
  await host.getByLabel("Room for Guest C").selectOption("1");
  await host.getByLabel(/automatically move all assigned/i).check();
  await host.getByRole("button", { name: /open all rooms/i }).click();
  await expect(b.guest.getByText(/room 1/i).first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => roomState(b.guest), { timeout: 30_000 }).toBe("connected");
  await expect.poll(async () => roomState(c.guest), { timeout: 30_000 }).toBe("connected");

  // B and C keep exchanging media inside the breakout room...
  const pair = [participants[1], participants[2]];
  const before = await directionBytes(pair);
  await b.guest.waitForTimeout(5_000);
  const after = await directionBytes(pair);
  expect(after["B->C"].video - before["B->C"].video).toBeGreaterThan(VIDEO_MIN);
  expect(after["C->B"].video - before["C->B"].video).toBeGreaterThan(VIDEO_MIN);
  // ...while the host (main session) is no longer in B's room.
  const bStats = await sfuStats(b.guest);
  expect(bStats[participants[0].peerId]).toBeUndefined();
  await b.context.close();
  await c.context.close();
  await hostContext.close();
});

test("waiting-room participant gets no media until admitted", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  await wakeChrome(host);
  await host.getByRole("button", { name: /more/i }).first().click();
  await host.getByRole("button", { name: /host tools/i }).first().click();
  const waitingToggle = host.getByRole("switch", { name: /waiting room/i }).first();
  await expect(waitingToggle).toBeVisible({ timeout: 10_000 });
  if ((await waitingToggle.getAttribute("aria-checked")) !== "true") {
    await waitingToggle.click();
    await expect(waitingToggle).toHaveAttribute("aria-checked", "true");
  }
  await host.getByRole("button", { name: /close host tools/i }).click();

  const context = await makeContext(browser);
  const guest = await context.newPage();
  await guest.goto(inviteHref);
  await guest.getByLabel(/your name/i).fill("Waiting Guest");
  await guest.getByRole("button", { name: /^join$/i }).click();
  await expect(guest.getByText(/waiting room|host to admit/i).first()).toBeVisible({ timeout: 20_000 });
  // No SFU connection while waiting: no token, no media.
  expect(await roomState(guest)).toBe("none");

  await expect(host.getByText(/waiting/i).first()).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: /^admit/i }).first().click();
  await expect(guest.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: guest },
  ]);
  await waitForFullMatrix(participants, 90_000);
  await context.close();
  await hostContext.close();
});

test("SFU reconnect restores media flow", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, hostContext, inviteHref } = await startHostedMeeting(browser);
  const b = await joinAsGuest(browser, inviteHref, "Guest B");
  const participants = await participantsOf([
    { name: "A", page: host },
    { name: "B", page: b.guest },
  ]);
  await waitForFullMatrix(participants, 90_000);

  await b.guest.evaluate(() => {
    const hooks = (window as unknown as { __sfuTest?: { simulateDrop: () => void; reconnect: () => Promise<void> } }).__sfuTest;
    if (hooks?.simulateDrop) hooks.simulateDrop();
    else void hooks?.reconnect();
  });
  const deadline = Date.now() + 60_000;
  let recovered = false;
  let previous = (await sfuStats(b.guest))[participants[0].peerId]?.inVideo ?? 0;
  while (Date.now() < deadline && !recovered) {
    await b.guest.waitForTimeout(3_000);
    const current = (await sfuStats(b.guest))[participants[0].peerId]?.inVideo ?? 0;
    if (current - previous > 10_000 && (await roomState(b.guest)) === "connected") recovered = true;
    previous = current;
  }
  expect(recovered).toBe(true);
  await b.context.close();
  await hostContext.close();
});
