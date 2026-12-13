import { expect, test, type Page } from "@playwright/test";

/**
 * Link audit: every full-opacity internal link in the primary
 * navigation must land on a real page; out-of-scope items must be
 * dimmed, non-navigating, aria-disabled and carry the tooltip.
 * No empty hrefs anywhere.
 */

const PAGES = ["/dashboard", "/meetings", "/settings", "/profile", "/"];

async function auditLinks(page: Page, route: string) {
  await page.goto(route);
  await page.waitForTimeout(800);

  const links = await page.evaluate(() => {
    const results: { href: string; text: string }[] = [];
    document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(anchor => {
      results.push({ href: anchor.getAttribute("href") ?? "", text: anchor.textContent?.trim().slice(0, 40) ?? "" });
    });
    return results;
  });

  for (const link of links) {
    expect(link.href, `${route}: empty href on "${link.text}"`).not.toBe("");
    expect(link.href, `${route}: dead "#" href on "${link.text}"`).not.toBe("#");
  }

  const internal = Array.from(new Set(links.map(link => link.href).filter(href => href.startsWith("/") && !href.startsWith("//"))));
  for (const href of internal) {
    const path = href.split("#")[0] || "/";
    const response = await page.request.get(path);
    expect(response.status(), `${route}: link ${href} should resolve`).toBeLessThan(400);
  }

  const dimmed = await page.evaluate(() => {
    const items: { text: string; title: string | null; navigates: boolean }[] = [];
    document.querySelectorAll<HTMLElement>("[aria-disabled='true']").forEach(element => {
      items.push({
        text: element.textContent?.trim().slice(0, 40) ?? "",
        title: element.getAttribute("title"),
        navigates: element.tagName === "A" && Boolean((element as HTMLAnchorElement).getAttribute("href")),
      });
    });
    return items;
  });
  for (const item of dimmed) {
    expect(item.navigates, `${route}: dimmed item "${item.text}" must not navigate`).toBe(false);
    expect(item.title ?? "", `${route}: dimmed item "${item.text}" needs the tooltip`).toContain("assessment clone");
  }
}

for (const route of PAGES) {
  test(`links on ${route} are real or honestly dimmed`, async ({ page }) => {
    await auditLinks(page, route);
  });
}

test("profile menu destinations are real", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /profile menu/i }).click();
  await page.locator("#portal-profile-menu").getByRole("link", { name: /^profile$/i }).click();
  await expect(page).toHaveURL(/\/profile/);

  await page.goto("/dashboard");
  await page.getByRole("button", { name: /profile menu/i }).click();
  await page.locator("#portal-profile-menu").getByRole("link", { name: /settings/i }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByRole("tab", { name: /meeting/i })).toBeVisible();

  await page.goto("/dashboard");
  await page.getByRole("button", { name: /profile menu/i }).click();
  await page.getByRole("button", { name: /get the app/i }).click();
  await expect(page.getByRole("dialog", { name: /get the app/i })).toBeVisible();
  await expect(page.getByText(/add to home screen|install/i).first()).toBeVisible();
});
