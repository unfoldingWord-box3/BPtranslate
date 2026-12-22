import { expect, test } from "@playwright/test";
import { closeTolerant, newUserContext } from "./helpers";
import { ZEC_CHAPTERS } from "./chapters";

const TEXT = {
  en: { ai: "Start an AI run", aiItem: "Translate chapter" },
  ar: { ai: "بدء تشغيل بالذكاء الاصطناعي", aiItem: "ترجمة الأصحاح" },
} as const;

// On a phone the notes screen's AI button moves into the account menu (#481).
// Its menu, left open while the window narrowed, then hung from a button that
// was gone, in the corner of the window (#990). It closes with its button; a
// dialog it opened stays.
for (const uiLang of ["en", "ar"] as const) {
  test(`notes screen closes the AI menu when its button leaves the header (${uiLang})`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { context } = await newUserContext(browser, "dev");
    try {
      await context.addInitScript((lang) => localStorage.setItem("be:uiLang", lang), uiLang);
      const page = await context.newPage();
      await page.setViewportSize({ width: 700, height: 800 });
      // The menu exists only in a translation project; the seeded one is a source.
      await page.route(
        "**/api/project-config",
        closeTolerant(page, async (route) => {
          const response = await route.fetch();
          const json = await response.json();
          await route.fulfill({ response, json: { ...json, config: { ...json.config, mode: "translation" } } });
        }),
      );
      await page.goto(`/#/notes/ZEC/${ZEC_CHAPTERS.readOnly.chapter}`);
      const button = page.getByRole("button", { name: TEXT[uiLang].ai, exact: true });
      const menu = page.getByRole("menu");
      const item = page.getByRole("menuitem", { name: TEXT[uiLang].aiItem }).first();
      const resize = async (width: number) => {
        await page.setViewportSize({ width, height: 800 });
        // Past the menu's own reposition delay and its closing animation.
        await page.waitForTimeout(700);
      };

      await button.click({ timeout: 15_000 });
      await expect(item).toBeVisible();
      await resize(660);
      await expect(item, "stays open while its button stays").toBeVisible();
      await resize(390);
      await expect(button).toHaveCount(0);
      await expect(menu, "closes with its button").toHaveCount(0);
      await resize(700);
      await expect(menu, "stays closed").toHaveCount(0);

      await button.click();
      await item.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      for (const width of [390, 700]) {
        await resize(width);
        await expect(dialog, `dialog at ${width}px`).toBeVisible();
      }
    } finally {
      await context.close();
    }
  });
}
