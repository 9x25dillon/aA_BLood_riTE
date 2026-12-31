import type { Page } from "@playwright/test";
import { expect, test } from "./helpers";

async function open(page: Page) {
  await page.goto("/");
  await expect(page.locator(".planet-node").first()).toBeVisible({ timeout: 20_000 });
}

const inked = (page: Page) =>
  page.locator(".rite-ink").evaluate((c) => {
    const el = c as HTMLCanvasElement;
    const d = el.getContext("2d")!.getImageData(0, 0, el.width, el.height).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return sum;
  });

test("ink moves behind the wheel and can be switched off for good", async ({ page }) => {
  await open(page);
  await expect.poll(() => inked(page)).toBeGreaterThan(0);
  const first = await inked(page);
  await expect.poll(() => inked(page)).not.toBe(first);

  await page.getByLabel("Ink behind the wheel").uncheck();
  await expect(page.locator(".rite-ink")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".chart-holo-stage svg")).toBeVisible();
  await expect(page.locator(".rite-ink")).toHaveCount(0);
});

test("reduced motion keeps a still picture", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect.poll(() => inked(page)).toBeGreaterThan(0);
  const first = await inked(page);
  await page.waitForTimeout(500);
  expect(await inked(page)).toBe(first);
});

test("large text scales the app, survives a reload and never widens the page", async ({ page }) => {
  await open(page);
  const size = () => page.locator(".controls label.field").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const before = await size();
  await page.getByLabel("Large text").check();
  expect(await size()).toBeGreaterThan(before * 1.15);
  await page.reload();
  await expect.poll(size).toBeGreaterThan(before * 1.15);
  const [doc, win] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(doc).toBeLessThanOrEqual(win + 1);
});

test("a saved reading is sealed in wax, then the seal leaves", async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.dispatchEvent(new Event("rite:sealed")));
  await expect(page.locator(".rite-seal")).toBeVisible();
  await expect(page.locator(".rite-seal")).toHaveCount(0);
});

test("without the effects file the app still works", async ({ page }) => {
  await page.route("**/rite*.wasm*", (r) =>
    r.request().resourceType() === "fetch" ? r.abort() : r.continue());
  await open(page);
  await expect(page.locator(".planet-node").first()).toBeVisible();
});
