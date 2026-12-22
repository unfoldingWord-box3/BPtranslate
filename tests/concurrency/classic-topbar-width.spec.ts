import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { newUserContext } from "./helpers";
import { ZEC_CHAPTERS } from "./chapters";

const CHAPTER = ZEC_CHAPTERS.shared.chapter;
// logos.autoFollow: the checkbox keeps this name when its label is hidden.
const LOGOS_LABEL = { en: "auto-follow", ar: "متابعة تلقائية" };

async function openClassic(browser: Browser, uiLang: string, width: number, logos = false) {
  const { context } = await newUserContext(browser, "dev");
  await context.addInitScript(
    ({ lang, logos }) => {
      try {
        localStorage.setItem("be:uiLang", lang);
        if (logos) localStorage.setItem("be:logosHidden", "false");
      } catch {
        /* ignore */
      }
    },
    { lang: uiLang, logos },
  );
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`/#/ZEC/${CHAPTER}/1`);
  const account = page.getByRole("button", { name: "D", exact: true });
  // While the chapter loads, Shell shows a shorter bar without the Import
  // button (the AI button of a source project, which global-setup seeds).
  const bar = account.locator("xpath=..");
  await expect(bar.getByTestId("CloudDownloadIcon")).toBeVisible({ timeout: 15_000 });
  return { context, page, account, bar };
}

// Resize to each width and list the ones that cut `el` off or don't show it.
async function widthsMissing(page: Page, el: Locator, widths: number[]): Promise<string[]> {
  const missing: string[] = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    // Let the bar's ResizeObserver collapse or widen it before measuring.
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.innerWidth)).toBe(width);
    const box = await el.boundingBox({ timeout: 1_000 }).catch(() => null);
    if (!box) missing.push(`${width}px: not shown`);
    else if (box.x < 0 || box.x + box.width > width) missing.push(`${width}px: ${box.x} to ${box.x + box.width}`);
  }
  return missing;
}

// Classic editor top bar between the phone layout and a full-width window
// (#969). The bar never wraps and clips what does not fit, so when it kept its
// wide layout with too little room the account circle, last in the row, ran off
// the screen.
for (const uiLang of ["en", "ar"] as const) {
  test(`classic top bar keeps the account circle on screen (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page, account } = await openClassic(browser, uiLang, 1280);
    try {
      const widths = [1280, 1100, 1040, 1000, 960, 900, 850, 820, 780, 700];
      expect(await widthsMissing(page, account, widths), "widths that cut off the account circle").toEqual([]);
    } finally {
      await context.close();
    }
  });

  // Auto-follow runs inside the Logos control, so hiding the control would also
  // stop Logos from following the active verse.
  test(`classic top bar keeps the Logos control and the account circle (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page, account, bar } = await openClassic(browser, uiLang, 1280, true);
    try {
      const widths = [1280, 1200, 1100, 1040, 960, 900, 850, 836];
      const missing = {
        logos: await widthsMissing(page, bar.getByRole("checkbox", { name: LOGOS_LABEL[uiLang], exact: true }), widths),
        account: await widthsMissing(page, account, widths),
      };
      expect(missing, "widths that hide or cut off a control").toEqual({ logos: [], account: [] });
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
