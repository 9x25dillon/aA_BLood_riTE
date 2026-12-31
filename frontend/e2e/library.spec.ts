// R-3: the Library (chapter VIII) — spine meter, ✦ Generate My Tome, vault &
// support in residence — and the Reading (chapter II) gathering soul + Oracle.
import { expect, test, openChapter, seedShelf } from "./helpers";

const ENTRY = {
  seed: "e2e-library-seed",
  savedAt: "2026-07-01T09:00:00.000Z",
  updatedAt: "2026-07-01T09:00:00.000Z",
  question: "What does the library hold?",
  spread: "three_card", source: "golden_dawn", lineage: "Golden Dawn / Hermetic",
  date: null, ai_source: "offline", model: null,
  report: "# ✦ ORACLE REPORT ✦\n\n## I. Bound\n\nA reading for the tome to bind.",
  birth: null,
};

test("the Library keeps saved readings and the vault, and sells nothing", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wheel-area svg").first()).toBeVisible();
  await seedShelf(page, ENTRY);
  await openChapter(page, "VIII");
  await expect(page.locator(".shelf-item")).toContainText(ENTRY.question);
  await expect(page.locator(".vault-export")).toBeVisible();
  await expect(page.locator(".tome-seg, .pricing-tiers, .lib-support-btn")).toHaveCount(0);
  await expect(page.locator(".chapter-refrain")).toContainText("life poem");
});

test("the Reading (II) gathers the soul profile and the Oracle beneath the Arcana", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wheel-area svg").first()).toBeVisible();
  await openChapter(page, "II");
  await expect(page.locator(".arcana-modal")).toBeVisible();
  await expect(page.locator(".soul-modal")).toBeVisible();
  await expect(page.locator(".oracle-modal")).toBeVisible();
  // No overlay chrome anywhere in the chapter.
  await expect(page.locator(".chapter-host .modal-overlay")).toHaveCount(0);
});
