import { expect, test, type Page } from "@playwright/test";

/**
 * Responsive audit: no page may scroll horizontally at any supported
 * viewport. The meeting toolbar may scroll its own control row, but
 * the document itself must never overflow.
 */

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const doc = document.documentElement;
    const offenders: string[] = [];
    const limit = doc.clientWidth + 1;
    document.querySelectorAll<HTMLElement>("body *").forEach(element => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.right > limit && rect.left < doc.clientWidth) {
        const name = `${element.tagName.toLowerCase()}${element.className && typeof element.className === "string" ? `.${element.className.split(" ").slice(0, 3).join(".")}` : ""}`;
        offenders.push(`${name} right=${Math.round(rect.right)}`);
      }
    });
    return {
      scrollWidth: Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0),
      clientWidth: doc.clientWidth,
      offenders: offenders.slice(0, 6),
    };
  });
  expect(
    report.scrollWidth,
    `${label}: horizontal overflow (scrollWidth ${report.scrollWidth} > clientWidth ${report.clientWidth}); offenders: ${report.offenders.join(", ") || "none found"}`,
  ).toBeLessThanOrEqual(report.clientWidth + 1);
}

async function auditRoute(page: Page, route: string, slug: string, setup?: (page: Page) => Promise<void>) {
  await page.goto(route);
  if (setup) await setup(page);
  await page.waitForTimeout(800);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    // Let media queries, animations and lazy media settle at the new
    // size before measuring.
    await page.waitForTimeout(700);
    await assertNoHorizontalOverflow(page, `${route} @ ${viewport.width}x${viewport.height}`);
    await page.screenshot({ path: `test-results/responsive/${slug}-${viewport.width}x${viewport.height}.png` });
  }
}

test("public pages do not overflow", async ({ page }) => {
  test.setTimeout(240_000);
  await auditRoute(page, "/", "landing");
  await auditRoute(page, "/login", "login");
  await auditRoute(page, "/signup", "signup");
  await auditRoute(page, "/join", "join");
  await auditRoute(page, "/terms", "terms");
  await auditRoute(page, "/privacy", "privacy");
  await auditRoute(page, "/support", "support");
  await auditRoute(page, "/test", "test");
  await auditRoute(page, "/no-such-page-404", "404");
});

test("portal pages do not overflow", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/dashboard");
  await expect(page.getByText(/upcoming/i).first()).toBeVisible({ timeout: 15_000 });
  await auditRoute(page, "/dashboard", "dashboard");
  await auditRoute(page, "/meetings", "meetings");
  await auditRoute(page, "/meeting/schedule", "schedule");
  await auditRoute(page, "/notes", "notes");
  await auditRoute(page, "/settings", "settings");
  await auditRoute(page, "/settings?tab=meeting", "settings-meeting");
  await auditRoute(page, "/settings?tab=audio-video", "settings-audio-video");
  await auditRoute(page, "/summaries", "summaries");
  await auditRoute(page, "/whiteboards", "whiteboards");
  await auditRoute(page, "/contacts", "contacts");
  await auditRoute(page, "/chat", "chat");
  await auditRoute(page, "/profile", "profile");
  await auditRoute(page, "/scheduler", "scheduler");
  await auditRoute(page, "/scheduler/poll", "scheduler-poll");
  await auditRoute(page, "/calendar", "calendar");
  await auditRoute(page, "/wc/home", "wc-home");
});

test("meeting detail, invite and room do not overflow", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText(/upcoming/i).first()).toBeVisible({ timeout: 15_000 });
  const created = await page.evaluate(async () => {
    const token = localStorage.getItem("zoomclone-token") ?? sessionStorage.getItem("zoomclone-token");
    const response = await fetch("http://localhost:8000/api/meetings/instant", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ title: "Responsive audit meeting" }),
    });
    return response.json();
  });
  const code = created.meeting_code as string;
  expect(code).toBeTruthy();

  await auditRoute(page, `/meetings/${code}`, "meeting-detail");
  await auditRoute(page, `/j/${code}`, "invite-join");

  await page.evaluate(
    ([meetingCode, name]) => {
      sessionStorage.setItem(`meeting-entry:${meetingCode}`, JSON.stringify({ name }));
    },
    [code, "Audit Host"],
  );
  await auditRoute(page, `/meeting/${code}`, "meeting-room", async roomPage => {
    await expect(roomPage.getByRole("button", { name: /mute|unmute/i }).first()).toBeVisible({ timeout: 20_000 });
  });
});
