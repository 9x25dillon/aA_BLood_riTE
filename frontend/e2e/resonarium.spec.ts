import type { Page } from "@playwright/test";
import { expect, pastThreshold, test } from "./helpers";

async function open(page: Page) {
  await pastThreshold(page);
  await page.locator('.dial-node[data-ch="V"]').click();
  await expect(page.getByRole("button", { name: "▶ Play time" })).toBeEnabled({ timeout: 20_000 });
}
const picture = (page: Page) => page.locator(".reso-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
const date = (page: Page) => page.locator(".reso-date b").innerText();

test("time plays, the picture moves, and pausing holds the date", async ({ page }) => {
  await open(page);
  await page.getByLabel("4D motion").selectOption("still");
  await page.getByLabel("Speed").selectOption("30");
  const first = await picture(page);
  const day = await date(page);
  await page.getByRole("button", { name: "▶ Play time" }).click();
  await expect.poll(() => date(page)).not.toBe(day);
  await page.getByRole("button", { name: "◼ Pause" }).click();
  expect(await picture(page)).not.toBe(first);
  const held = await date(page);
  await page.waitForTimeout(600);
  expect(await date(page)).toBe(held);
});

test("the next exact aspect is listed, with its gematria, and works on the flat dial", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Next exact aspect/ }).click();
  await expect(page.locator(".reso-jump").first()).toBeVisible();
  await expect(page.locator(".reso-lists li").first()).toContainText("0.0° from exact");
  await expect(page.locator(".reso-lists")).toContainText("Gematria");
  await page.getByLabel("Shape").selectOption("dial");
  await expect(page.getByLabel("4D motion")).toHaveCount(0);
});

test("sound starts from a tap, on one audio context, and leaving stops it", async ({ page }) => {
  await page.addInitScript(() => {
    const Real = window.AudioContext;
    const built: AudioContext[] = [];
    Object.assign(window, { __built: built });
    window.AudioContext = class extends Real { constructor() { super(); built.push(this); } };
  });
  await open(page);
  const states = () => page.evaluate(() => (window as unknown as { __built: AudioContext[] }).__built.map((c) => c.state));
  expect(await states()).toEqual([]);
  await page.getByRole("button", { name: "♪ Sound" }).click();
  await expect(page.getByRole("button", { name: "◼ Silence" })).toBeVisible();
  expect(await states()).toEqual(["running"]);
  await page.getByRole("button", { name: "Harmonics", exact: true }).click();
  await expect.poll(states).toEqual(["closed"]);
});

test("the transit timeline opens it on the chosen date", async ({ page }) => {
  await pastThreshold(page);
  await page.getByLabel("Transit date and time").fill("2031-05-04T12:00");
  await page.getByRole("button", { name: /Watch and hear it move/ }).click();
  await expect(page.locator(".reso-date b")).toContainText("2031", { timeout: 20_000 });
});

test("reduced motion opens it still, and nothing plays by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(page.getByLabel("4D motion")).toHaveValue("still");
  await page.waitForTimeout(500);
  const first = await picture(page);
  await page.waitForTimeout(500);
  expect(await picture(page)).toBe(first);
});

test("a birth long ago still plays, and the rim is drawn once", async ({ page }) => {
  // Past 80 years the timeline ends 20 years from now. That end once crept
  // forward with the clock, which reset the date and redrew everything.
  await page.addInitScript(() => {
    const w = window as unknown as { signs: number };
    w.signs = 0;
    const real = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...a: Parameters<typeof real>) { w.signs++; return real.apply(this, a); };
  });
  await open(page);
  await page.evaluate(async () => {
    const { useStore } = await import("/src/store/useStore.ts" as string);
    useStore.setState({ birth: { ...useStore.getState().birth, year: 1879 } });
  });
  await expect(page.locator(".reso-date span")).toContainText("age 14");
  await page.getByLabel("4D motion").selectOption("breathe");
  await page.getByLabel("Speed").selectOption("365");
  const year = Number((await date(page)).match(/\d{4}$/)![0]);
  await page.getByRole("button", { name: "▶ Play time" }).click();
  await expect.poll(async () => Number((await date(page)).match(/\d{4}$/)![0])).toBeGreaterThan(year + 1);
  const signs = () => page.evaluate(() => (window as unknown as { signs: number }).signs);
  const drawn = await signs();
  await page.waitForTimeout(1500);
  expect(await signs()).toBe(drawn);
});
