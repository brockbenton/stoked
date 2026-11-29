/**
 * The unwrap: confetti only on a live unwrap, and an amount that is readable in
 * every frame where it shows.
 */
import { expect, test, type Page } from "@playwright/test";
import { giftUrl, ids, pinClock } from "./helpers";

declare global {
  interface Window {
    bursts: number;
  }
}

test.beforeEach(async ({ page }) => {
  await pinClock(page);
  // Count every burst ever added, so a short-lived one can't slip past an assertion.
  await page.addInitScript(() => {
    window.bursts = 0;
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n instanceof Element && (n.matches(".confetti") || n.querySelector(".confetti"))) window.bursts += 1;
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
});

const bursts = (page: Page) => page.evaluate(() => window.bursts);
const reveal = (page: Page) => page.getByRole("heading", { name: "$10.00 of Nvidia" });

/** The closed box that opens on arrival, with the page clock stopped so frames can be stepped. */
async function openClosedSheet(page: Page) {
  await page.goto(giftUrl(ids.wrapped));
  await page.clock.runFor(1000);
  const unwrap = page.getByRole("button", { name: "Unwrap the gift" });
  await expect(unwrap).toBeVisible();
  await page.clock.pauseAt(new Date("2026-11-28T15:11:00.000Z"));
  return unwrap;
}

test("a live unwrap bursts confetti that carries on over the reveal, then removes itself", async ({ page }) => {
  const unwrap = await openClosedSheet(page);
  await unwrap.click();

  // Winding up: nothing has popped yet, even though the gift has arrived.
  await page.clock.runFor(350);
  await expect(page.locator(".closed__amount")).toHaveCSS("opacity", "0");
  await expect(page.locator(".confetti")).toHaveCount(0);

  await page.clock.runFor(150);
  const confetti = page.locator(".confetti");
  await expect(page.locator(".closed.is-open")).toBeAttached();
  await expect(confetti).toHaveCount(1);
  await expect(confetti).toHaveAttribute("aria-hidden", "true");
  await expect(confetti).toHaveCSS("pointer-events", "none");
  await expect(confetti).toHaveCSS("position", "fixed");
  await expect(reveal(page)).toHaveCount(0);

  // Only transform and opacity move, which a phone can animate off the main thread.
  const animated = await confetti.evaluate((el) => {
    const keys = new Set<string>();
    for (const a of el.getAnimations({ subtree: true })) {
      for (const frame of (a.effect as KeyframeEffect).getKeyframes()) Object.keys(frame).forEach((k) => keys.add(k));
    }
    return [...keys].filter((k) => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort();
  });
  expect(animated).toEqual(["opacity", "transform"]);

  // The same burst, not a second one, is still falling after the view switches.
  await confetti.evaluate((el) => el.setAttribute("data-first", ""));
  await page.clock.runFor(800);
  await expect(reveal(page)).toBeVisible();
  await expect(page.locator(".confetti[data-first]")).toHaveCount(1);

  // It never gets in the way of the claim, then it cleans itself up without moving anything.
  // (Measure once the reveal's own entrance has finished; the confetti is still falling.)
  await page.locator(".reveal").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await expect(confetti).toHaveCount(1);
  const before = await reveal(page).boundingBox();
  await page.getByRole("button", { name: "Claim to my wallet" }).click({ trial: true });
  await expect(confetti).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => reveal(page).boundingBox()).toEqual(before);
  expect(await bursts(page)).toBe(1);
});

test("the amount is solid dark text on its own white tag in every frame where it shows", async ({ page }) => {
  const unwrap = await openClosedSheet(page);
  await unwrap.click();
  await page.clock.runFor(500);
  const tag = page.locator(".closed.is-open .closed__amount");
  await expect(tag).toHaveText("$10.00");
  await expect(tag).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(tag).toHaveCSS("color", "rgb(18, 55, 42)"); // green-900 on white, about 13:1

  const frames = await tag.evaluate((el) => {
    const pop = el.getAnimations().find((a) => (a as CSSAnimation).animationName === "amount-resolve")!;
    pop.pause();
    const end = Number(pop.effect!.getComputedTiming().endTime);
    const out: Array<{ opacity: string; filter: string }> = [];
    for (let t = 0; t <= end; t += 10) {
      pop.currentTime = t;
      const s = getComputedStyle(el);
      out.push({ opacity: s.opacity, filter: s.filter });
    }
    return out;
  });
  expect(frames.length).toBeGreaterThan(20);
  for (const f of frames) expect(f).toEqual({ opacity: "1", filter: "none" });
});

test("no horizontal scroll at 320px while the confetti flies", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const unwrap = await openClosedSheet(page);
  await unwrap.click();
  await page.clock.runFor(500);
  await expect(page.locator(".confetti")).toHaveCount(1);
  await page.clock.resume();
  for (let i = 0; i < 12; i++) {
    const overflow = await page.evaluate(() => {
      const sheet = document.querySelector(".sheet")!;
      return {
        page: document.documentElement.scrollWidth - window.innerWidth,
        sheet: sheet.scrollWidth - sheet.clientWidth,
      };
    });
    expect(overflow.page).toBeLessThanOrEqual(0);
    expect(overflow.sheet).toBeLessThanOrEqual(0);
    await page.waitForTimeout(150);
  }
});

for (const key of ["opened", "claiming", "claimed"] as const) {
  test(`loading an already ${key} gift shows no confetti`, async ({ page }) => {
    await page.goto(giftUrl(ids[key], { sim: "claim-stuck" }));
    await page.clock.runFor(3000);
    await expect(page.getByRole("article", { name: "Gift from Alex" })).toBeVisible();
    if (key !== "claimed") await expect(reveal(page)).toBeVisible();
    expect(await bursts(page)).toBe(0);
  });
}

test("closing mid-burst removes it, and reopening the sheet doesn't replay it", async ({ page }) => {
  const unwrap = await openClosedSheet(page);
  await unwrap.click();
  await page.clock.runFor(1300);
  await expect(reveal(page)).toBeVisible();
  await expect(page.locator(".confetti")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".confetti")).toHaveCount(0);
  await page.getByRole("button", { name: "Show gift" }).click();
  await expect(reveal(page)).toBeVisible();
  await page.clock.runFor(2000);
  await expect(page.locator(".confetti")).toHaveCount(0);
  expect(await bursts(page)).toBe(1);
});

test.describe("closing the sheet mid-unwrap sticks", () => {
  const dialog = (page: Page) => page.getByRole("dialog");
  const card = (page: Page) => page.getByRole("button", { name: /Alex sent you a gift/ });

  // The open response lands at 250ms and the pop at 450ms.
  for (const [when, ms] of [
    ["before the gift arrives", 100],
    ["after it arrives, before the pop", 350],
  ] as const) {
    test(`closed ${when}: it stays closed, the gift still opens, and nothing bursts`, async ({ page }) => {
      const unwrap = await openClosedSheet(page);
      await unwrap.click();
      await page.clock.runFor(ms);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      await page.clock.runFor(3000);
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.getByRole("article", { name: "Gift from Alex" })).toBeVisible();
      const show = page.getByRole("button", { name: "Show gift" });
      await expect(show).toBeFocused();
      expect(await bursts(page)).toBe(0);
      await show.click();
      await expect(reveal(page)).toBeVisible();
      await expect(page.locator(".confetti")).toHaveCount(0);
    });
  }

  test("closed during the pop: it stays closed and the confetti goes with it", async ({ page }) => {
    const unwrap = await openClosedSheet(page);
    await unwrap.click();
    await page.clock.runFor(600);
    await expect(page.locator(".confetti")).toHaveCount(1);
    await page.getByRole("button", { name: "Close" }).click();
    await page.clock.runFor(3000);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(".confetti")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show gift" })).toBeVisible();
    expect(await bursts(page)).toBe(1);
  });

  test("with reduced motion too", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const unwrap = await openClosedSheet(page);
    await unwrap.click();
    await page.clock.runFor(100);
    await page.keyboard.press("Escape");
    await page.clock.runFor(3000);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show gift" })).toBeVisible();
  });

  test("a box reopened from the card before the gift arrives goes to the reveal, without confetti", async ({ page }) => {
    const unwrap = await openClosedSheet(page);
    await unwrap.click();
    await page.clock.runFor(50);
    await page.keyboard.press("Escape");
    await card(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.clock.runFor(2000);
    await expect(reveal(page)).toBeVisible();
    expect(await bursts(page)).toBe(0);
  });

  test("a refused open doesn't bring the box back", async ({ page }) => {
    // In the last minute before it opens, the box can be tapped and the server says too early.
    await page.clock.setSystemTime(new Date("2026-12-25T07:59:30.000Z"));
    await page.goto(giftUrl(ids.wrappedScheduled));
    await page.clock.runFor(1000);
    const unwrap = page.getByRole("button", { name: "Unwrap the gift" });
    await expect(unwrap).toBeVisible();
    await page.clock.pauseAt(new Date("2026-12-25T07:59:40.000Z"));
    await unwrap.click();
    await page.clock.runFor(100);
    await page.keyboard.press("Escape");
    await page.clock.runFor(3000);
    await expect(dialog(page)).toHaveCount(0);
    await expect(card(page)).toBeFocused();
    expect(await bursts(page)).toBe(0);
    // The answer was still taken in: the box now says to come back.
    await card(page).click();
    await expect(page.getByText(/It opens Fri, Dec 25.*Come back then\./)).toBeVisible();
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("a live unwrap reveals the gift with no confetti", async ({ page }) => {
    const unwrap = await openClosedSheet(page);
    await unwrap.click();
    await page.clock.runFor(600);
    await expect(reveal(page)).toBeVisible();
    await page.clock.runFor(2000);
    await expect(page.locator(".confetti")).toHaveCount(0);
    expect(await bursts(page)).toBe(0);
  });
});
