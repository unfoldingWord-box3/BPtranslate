import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { closeTolerant, newUserContext } from "./helpers";
import { ZEC_CHAPTERS } from "./chapters";

const CHAPTER = ZEC_CHAPTERS.shared.chapter;
// logos.autoFollow: the checkbox keeps this name when its label is hidden.
const LOGOS_LABEL = { en: "auto-follow", ar: "متابعة تلقائية" };

const TEXT = {
  en: {
    prefs: "Preferences",
    more: "More",
    layouts: "Layouts",
    classic: "Classic",
    import: "Import",
    ai: "Start an AI run",
    aiItem: "Translate chapter",
    saved: "Saved",
    offline: "Offline",
    goToActive: "go to active",
  },
  ar: {
    prefs: "التفضيلات",
    more: "المزيد",
    layouts: "التخطيطات",
    classic: "Classic",
    import: "استيراد",
    ai: "بدء تشغيل بالذكاء الاصطناعي",
    aiItem: "ترجمة الأصحاح",
    saved: "تم الحفظ",
    offline: "غير متصل",
    goToActive: "الانتقال إلى النشط",
  },
} as const;

async function openClassic(browser: Browser, uiLang: "en" | "ar", width: number, logos = false, translation = false) {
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
  if (translation) {
    await page.route(
      "**/api/project-config",
      closeTolerant(page, async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        await route.fulfill({ response, json: { ...json, config: { ...json.config, mode: "translation" } } });
      }),
    );
  }
  await page.goto(`/#/ZEC/${CHAPTER}/1`);
  const account = page.getByRole("button", { name: "D", exact: true });
  // While the chapter loads, Shell shows a shorter bar without the Import
  // button (the AI button of a source project, which global-setup seeds).
  const bar = account.locator("xpath=..");
  const aiIcon = bar.getByTestId(translation ? "AutoAwesomeIcon" : "CloudDownloadIcon");
  // On a phone that button is inside More, so wait for the scripture toolbar.
  if (width >= 600) await expect(aiIcon).toBeVisible({ timeout: 15_000 });
  else await expect(page.getByText(TEXT[uiLang].goToActive, { exact: true })).toBeVisible({ timeout: 15_000 });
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

async function expectOnScreen(el: Locator, width: number, what: string) {
  await expect(el, what).toBeVisible();
  const box = (await el.boundingBox())!;
  expect(box.x, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what}: right edge`).toBeLessThanOrEqual(width);
}

// Phone widths (#973): the pickers, the save status, More and the account circle
// stay on the bar. The AI menu and Layouts move into More where the row has no
// room for them.
for (const uiLang of ["en", "ar"] as const) {
  const text = TEXT[uiLang];

  test(`classic top bar on a phone keeps its controls on screen and they open (${uiLang})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { context, page, account, bar } = await openClassic(browser, uiLang, 1280);
    try {
      for (const width of [600, 390, 360]) {
        // A fresh load at this width, not only a resize.
        await page.setViewportSize({ width, height: 800 });
        await page.reload();
        const more = bar.getByRole("button", { name: text.more, exact: true });
        const pickers = bar.getByRole("combobox");
        await expect(pickers).toHaveCount(2, { timeout: 15_000 });
        await expectOnScreen(pickers.nth(0), width, `book picker at ${width}px`);
        await expectOnScreen(pickers.nth(1), width, `chapter picker at ${width}px`);
        await expectOnScreen(bar.getByRole("button", { name: text.saved, exact: true }), width, `status at ${width}px`);
        await expectOnScreen(more, width, `More at ${width}px`);
        await expectOnScreen(account, width, `account at ${width}px`);

        await account.click();
        await expectOnScreen(page.getByRole("menuitem", { name: text.prefs }), width, `account menu at ${width}px`);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);

        await more.click();
        await expectOnScreen(page.getByRole("menu"), width, `More menu at ${width}px`);
        if (width === 600) {
          await page.keyboard.press("Escape");
          await expect(page.getByRole("menu")).toHaveCount(0);
          await bar.getByRole("button", { name: text.layouts, exact: true }).click();
        } else {
          await page.getByRole("menuitem", { name: text.layouts, exact: true }).click();
        }
        await expectOnScreen(page.getByRole("menuitem", { name: text.classic, exact: true }), width, `Layouts at ${width}px`);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);

        // ZEC is a source project here, so its AI button is Import.
        if (width === 600) {
          await bar.getByRole("button", { name: text.import, exact: true }).click();
        } else {
          await more.click();
          await page.getByRole("menuitem", { name: new RegExp(`^${text.import} `) }).and(page.getByTestId("more-pipeline")).click();
        }
        await expect(page.getByRole("dialog")).toBeVisible();
      }
    } finally {
      await context.close();
    }
  });

  test(`classic top bar on a phone keeps the AI menu of a translation project in More (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page, account, bar } = await openClassic(browser, uiLang, 390, false, true);
    try {
      const more = bar.getByRole("button", { name: text.more, exact: true });
      await more.click();
      await page.getByRole("menuitem", { name: text.ai, exact: true }).click();
      await expectOnScreen(page.getByRole("menuitem", { name: text.aiItem }).first(), 390, "AI menu");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(more, "focus returns to More").toBeFocused();
      await expectOnScreen(account, 390, "account");
    } finally {
      await context.close();
    }
  });

  test(`classic top bar on a phone names the save state behind its icon (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context, page, bar } = await openClassic(browser, uiLang, 390);
    try {
      const status = (name: string) => bar.getByRole("button", { name, exact: true });
      await expect(status(text.saved)).toBeVisible();
      await context.setOffline(true);
      await expect(status(text.offline)).toBeVisible();
      await expect(status(text.offline).getByTestId("CloudOffIcon")).toBeVisible();
      await status(text.offline).click();
      await expect(page.getByRole("presentation").getByText(text.offline).first()).toBeVisible();
      await page.keyboard.press("Escape");
      await context.setOffline(false);
      await expect(status(text.saved)).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

// Shrinking the window takes the Layouts and AI buttons off the bar (#988). A
// menu left open then hung from a button that was gone, in the corner of the
// window, so it closes with its button. A dialog it opened stays.
for (const uiLang of ["en", "ar"] as const) {
  const text = TEXT[uiLang];

  test(`classic top bar closes Layouts and the AI menu when their buttons leave the bar (${uiLang})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { context, page, bar } = await openClassic(browser, uiLang, 700, false, true);
    try {
      const menu = page.getByRole("menu");
      const more = bar.getByRole("button", { name: text.more, exact: true });
      const resize = async (width: number) => {
        await page.setViewportSize({ width, height: 800 });
        // Past the menu's own reposition delay and its closing animation.
        await page.waitForTimeout(700);
      };
      const menus = [
        {
          name: "Layouts",
          button: bar.getByRole("button", { name: text.layouts, exact: true }),
          inMore: page.getByRole("menuitem", { name: text.layouts, exact: true }),
          item: page.getByRole("menuitem", { name: text.classic, exact: true }),
        },
        {
          name: "AI menu",
          button: bar.locator("button", { has: page.getByTestId("AutoAwesomeIcon") }),
          inMore: page.getByTestId("more-pipeline"),
          item: page.getByRole("menuitem", { name: text.aiItem }).first(),
        },
      ];
      for (const { name, button, inMore, item } of menus) {
        await button.click();
        await expect(item).toBeVisible();
        // The status label goes at this width; the buttons stay.
        await resize(620);
        await expectOnScreen(item, 620, `${name} while its button stays`);
        // Nor does it fade out in the corner, above where a menu under the bar can be (#991).
        await page.evaluate(() => {
          const w = window as unknown as { cornerFrames: number };
          w.cornerFrames = 0;
          const end = performance.now() + 1_000;
          const sample = () => {
            const paper = document.querySelector(".MuiMenu-paper");
            if (paper && Number(getComputedStyle(paper).opacity) > 0 && paper.getBoundingClientRect().top < 30) w.cornerFrames++;
            if (performance.now() < end) requestAnimationFrame(sample);
          };
          sample();
        });
        await resize(390);
        await expect(menu, `${name} closes with its button`).toHaveCount(0);
        const cornerFrames = await page.evaluate(() => (window as unknown as { cornerFrames: number }).cornerFrames);
        expect(cornerFrames, `frames with ${name} in the corner`).toBe(0);

        await more.click();
        await inMore.click();
        await expectOnScreen(item, 390, `${name} opened from More`);
        // More stays on the bar, so what hangs from it stays open.
        await resize(500);
        await expectOnScreen(item, 500, `${name} from More, still a phone`);
        await resize(700);
        await expectOnScreen(item, 700, `${name} from More, buttons back on the bar`);
        // The bar's own button leaves again, but this menu hangs from More (#990).
        await resize(390);
        await expectOnScreen(item, 390, `${name} from More, back on a phone`);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        // Closed for good: going through the phone width again reopens nothing.
        await resize(390);
        await resize(700);
        await expect(menu, `${name} stays closed`).toHaveCount(0);
      }

      // The run's confirm dialog and the import dialog, opened from the AI menu.
      const dialog = page.getByRole("dialog");
      const importItem = page.getByRole("menuitem").filter({ has: page.getByTestId("CloudDownloadIcon") });
      for (const [name, item] of [["confirm", menus[1].item], ["import", importItem]] as const) {
        await menus[1].button.click();
        await item.click();
        await expect(dialog).toBeVisible();
        for (const width of [390, 700]) {
          await resize(width);
          await expect(dialog, `${name} dialog at ${width}px`).toBeVisible();
        }
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  });
}
