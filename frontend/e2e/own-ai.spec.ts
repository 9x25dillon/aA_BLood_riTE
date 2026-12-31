import { test, expect } from "./helpers";

test("a reply pasted from the reader's own AI app becomes the reading", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wheel-area svg").first()).toBeVisible();
  await page.getByRole("button", { name: /Ask with my AI app/ }).click();
  const panel = page.locator(".own-ai");
  await panel.getByRole("combobox").selectOption("Claude");
  await panel.getByRole("textbox").fill("## Your Sun\nA steady light.");
  await panel.getByRole("button", { name: "Save reading" }).click();
  await expect(page.locator(".interp")).toContainText("A steady light.");
  await expect(page.locator(".tag", { hasText: "Claude" })).toBeVisible();
});

test("on a phone, Ask jumps to the question box", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout only");
  await page.goto("/");
  await page.getByRole("button", { name: "✦ Ask", exact: true }).click();
  await expect(page.locator("#margin-ask")).toBeFocused();
  await expect(page.locator("#margin-ask")).toBeInViewport();
  // The on-screen keyboard shrinks the view after the tap.
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width, height: Math.round(height * 0.45) });
  await expect(page.locator("#margin-ask")).toBeInViewport({ ratio: 1 });
});
