import { expect, test, type Browser } from "@playwright/test";
import { newUserContext } from "./helpers";
import { ZEC_CHAPTERS } from "./chapters";

const CHAPTER = ZEC_CHAPTERS.shared.chapter;

async function openClassic(browser: Browser, uiLang: string, width: number) {
  const { context } = await newUserContext(browser, "dev");
  await context.addInitScript((lang) => {
    try {
      localStorage.setItem("be:uiLang", lang);
    } catch {
      /* ignore */
    }
  }, uiLang);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`/#/ZEC/${CHAPTER}/1`);
  const account = page.getByRole("button", { name: "D", exact: true });
  await expect(account).toBeAttached({ timeout: 15_000 });
  return { context, page, account };
}

// Classic editor top bar between the phone layout and a full-width window
// (#969). The bar never wraps and clips what does not fit, so when it kept its
// wide layout with too little room the account circle, last in the row, ran off
// the screen.
for (const uiLang of ["en", "ar"]) {
  test(`classic top bar keeps the account circle on screen (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page, account } = await openClassic(browser, uiLang, 1280);
    try {
      const cutOff: string[] = [];
      for (const width of [1280, 1100, 1040, 1000, 960, 900, 850, 820, 780, 700]) {
        await page.setViewportSize({ width, height: 800 });
        // Let the bar's ResizeObserver collapse or widen it before measuring.
        await page.waitForTimeout(400);
        const box = await account.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, window: window.innerWidth };
        });
        expect(box.window).toBe(width);
        if (box.left < 0 || box.right > width) cutOff.push(`${width}px: ${box.left} to ${box.right}`);
      }
      expect(cutOff, "window widths that cut off the account circle").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test(`classic top bar shows the whole reference hint (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page } = await openClassic(browser, uiLang, 1280);
    try {
      const hint = page.locator("input[placeholder]:not([role=combobox])").first();
      const room = await hint.evaluate((el: HTMLInputElement) => {
        const style = getComputedStyle(el, "::placeholder");
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const own = getComputedStyle(el);
        const padding = parseFloat(own.paddingLeft) + parseFloat(own.paddingRight);
        return el.clientWidth - padding - ctx.measureText(el.placeholder).width;
      });
      expect(room, "spare room around the reference hint, in px").toBeGreaterThanOrEqual(0);
    } finally {
      await context.close();
    }
  });
}
