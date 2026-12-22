// Template links and search, and the languages the aligner names (#980).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import i18next from "i18next";
import * as labels from "./templateLabels.ts";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const codes = readdirSync(new URL("../i18n/locales/", import.meta.url)).map((f) => f.replace(/\.json$/, ""));
const i18n = i18next.createInstance();
await i18n.init({
  resources: Object.fromEntries(codes.map((c) => [c, { translation: JSON.parse(read(`i18n/locales/${c}.json`)) }])),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

// How each language writes English, Hebrew and Greek in these strings.
const NAMES = {
  ar: [/الإنجليزية/, /العبرية/, /اليونانية/],
  bn: [/ইংরেজি/, /হিব্রু/, /গ্রিক/],
  en: [/English/, /Hebrew/, /Greek/],
  es: [/inglés/, /hebreo/, /griego/],
  fa: [/انگلیسی/, /عبری/, /یونانی/],
  fr: [/anglais/, /hébreu/, /grec/],
  hi: [/अंग्रेज़ी/, /इब्रानी/, /यूनानी/],
  id: [/Inggris/, /Ibrani/, /Yunani/],
  ne: [/अङ्ग्रेजी/, /हिब्रू/, /ग्रीक/],
  pt: [/inglês/, /hebraico/, /grego/],
  ru: [/английск/, /иврит/, /греческ/],
  sw: [/Kiingereza/, /Kiebrania/, /Kigiriki/],
  th: [/อังกฤษ/, /ฮีบรู/, /กรีก/],
  ur: [/انگریزی/, /عبرانی/, /یونانی/],
};
const SOURCE_KEYS = ["dragHint", "openDualTooltip", "dualSubtitle", "hebrewInfoTooltip", "hebrewInfo"];

test("no aligner text says English, in any language", () => {
  assert.deepEqual(Object.keys(NAMES), codes);
  for (const c of codes) {
    const aligner = JSON.parse(read(`i18n/locales/${c}.json`)).aligner;
    for (const [key, value] of Object.entries(aligner)) assert.doesNotMatch(value, NAMES[c][0], `${c} ${key}`);
  }
});

test("the aligner names Hebrew for an Old Testament book and Greek for a New Testament one", () => {
  for (const c of codes) {
    const t = i18n.getFixedT(c);
    const [, hebrew, greek] = NAMES[c];
    for (const key of SOURCE_KEYS) {
      const ot = t(`aligner.${key}`);
      const nt = t(`aligner.${key}`, { context: "greek" });
      assert.match(ot, hebrew, `${c} ${key}`);
      assert.doesNotMatch(ot, greek, `${c} ${key}`);
      assert.match(nt, greek, `${c} ${key}`);
      assert.doesNotMatch(nt, hebrew, `${c} ${key}`);
    }
  }
  // Every place that shows one of these strings picks it by book.
  const src = read("components/AlignmentPanel.tsx") + read("components/SideBySideAligner.tsx");
  for (const key of SOURCE_KEYS) {
    const uses = src.match(new RegExp(`t\\("aligner\\.${key}"[^)]*`, "g")) ?? [];
    assert.equal(uses.length, 1, key);
    assert.match(uses[0], /context: sourceContext/, key);
  }
});

test("the built-in templates' type gets a translated label, and every other type stays as it is", () => {
  const { templateTypeLabel } = labels;
  assert.equal(templateTypeLabel("quick-fill", i18n.getFixedT("en")), "quick-fill");
  assert.equal(templateTypeLabel("quick-fill", i18n.getFixedT("ar")), "تعبئة سريعة");
  assert.equal(templateTypeLabel("Note", i18n.getFixedT("ar")), "Note");
  assert.match(read("components/TemplateWorkspace.tsx"), /templateTypeLabel\(g\.type, t\)/);
});

test("template search finds the stored value and the label on screen", () => {
  const { templateMatches } = labels;
  const ar = i18n.getFixedT("ar");
  const builtin = { template_id: "builtin-tcm", support_ref: "(built-in)", type: "quick-fill" };
  const idiom = { template_id: "figs-idiom-01", support_ref: "figs-idiom", type: null };
  for (const q of ["(built-in)", "مضمّن", "TCM", "quick-fill", "تعبئة"]) {
    assert.equal(templateMatches(builtin, q, ar), true, q);
    assert.equal(templateMatches(idiom, q, ar), false, q);
  }
  assert.equal(templateMatches(idiom, "IDIOM", ar), true);
  for (const f of ["TemplateWorkspace", "flows/CurateScreen"]) {
    assert.match(read(`components/${f}.tsx`), /units\.filter\(\(u\) => templateMatches\(u, q(?:uery)?, t\)\)/, f);
  }
});

test("a template opened by its address waits for the first list, which creates the templates", () => {
  assert.match(read("components/TemplateWorkspace.tsx"), /\) : !loaded \?/);
  assert.match(read("components/flows/CurateScreen.tsx"), /templateId && !loaded \?/);
  const curate = read("components/flows/CurateEditor.tsx");
  assert.match(curate, /e instanceof ApiError && e\.status === 404 \? null/);
});
