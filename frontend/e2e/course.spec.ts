import { test, expect, openChapter } from "./helpers";

// The Course is open to everyone. The writer is stubbed off, so this drives the
// deterministic edition.

test("classroom offers the course; and writes it for anyone", async ({ page }) => {
  await page.goto("/");
  await openChapter(page, "II");
  await expect(page.locator(".arcana-modal")).toBeVisible();

  await page.getByRole("button", { name: "Classroom" }).click();
  // The learning path renders first (deterministic, free).
  await expect(page.locator(".arc-path")).toBeVisible({ timeout: 15_000 });

  const compose = page.getByRole("button", { name: /Compose my course/ });
  await expect(compose).toBeVisible();
  await compose.click();

  await expect(page.locator(".arc-error")).toHaveCount(0);
  await expect(page.locator(".arc-course")).toBeVisible({ timeout: 25_000 });
});
