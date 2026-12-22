// Words that stayed English in the Arabic interface, and alignment messages
// that named the wrong texts (#978).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import i18next from "i18next";
import { formatDraftMeta } from "./draftLocation.ts";
import { templateSupportLabel } from "./templateLabels.ts";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const locale = (code) => ({ translation: JSON.parse(read(`i18n/locales/${code}.json`)) });
const i18n = i18next.createInstance();
await i18n.init({ resources: { en: locale("en"), ar: locale("ar") }, interpolation: { escapeValue: false } });
const en = i18n.getFixedT("en");
const ar = i18n.getFixedT("ar");

test("built-in templates get a translated label, and every other support reference stays as it is", () => {
  assert.equal(templateSupportLabel("(built-in)", en), "(built-in)");
  assert.equal(templateSupportLabel("(built-in)", ar), "(مضمّن)");
  assert.equal(templateSupportLabel("figs-idiom", ar), "figs-idiom");
  const draft = { kind: "template", templateId: "builtin-tcm", supportRef: "(built-in)" };
  assert.equal(formatDraftMeta(draft), "(built-in) · builtin-tcm");
  assert.equal(formatDraftMeta(draft, ar), "(مضمّن) · builtin-tcm");
});

test("the Templates screens show the label but still group by the stored value", () => {
  const curate = read("components/flows/CurateScreen.tsx");
  assert.match(curate, /<Box key=\{supportRef\}>/);
  assert.match(curate, /\{templateSupportLabel\(supportRef, t\)\}/);
  const classic = read("components/TemplateWorkspace.tsx");
  assert.equal(classic.match(/templateSupportLabel\(u(?:nit)?\.support_ref, t\)/g)?.length, 2);
});

test("the lint chip and menu read as before in English and have no English in Arabic", () => {
  const texts = (t, n) => [
    t("topbar.lint.tooltip", { count: n, book: "OBA", integrity: ` (+${t("topbar.lint.integrity", { n: 2 })})` }),
    t("topbar.lint.menuTitle", { book: "OBA" }),
    t("topbar.lint.needDecision", { count: n }),
  ];
  assert.deepEqual(texts(en, 1), [
    "1 issue to clean up in OBA (+2 integrity) — click to review", "OBA — issues to clean up", "1 needs a decision",
  ]);
  assert.deepEqual(texts(en, 3), [
    "3 issues to clean up in OBA (+2 integrity) — click to review", "OBA — issues to clean up", "3 need a decision",
  ]);
  for (const n of [0, 1, 2, 3, 11, 100]) {
    for (const s of texts(ar, n)) assert.doesNotMatch(s.replaceAll("OBA", ""), /[A-Za-z{}]/, s);
  }
  const src = read("components/BookLintIndicator.tsx");
  assert.doesNotMatch(src, /to clean up in|— issues to clean up|a decision|\} integrity|click to review/);
});

test("alignment messages name the project's texts and never call the words English", () => {
  const names = { left: "AVD", right: "NAV" };
  assert.equal(en("flowAlign.screen.noDualContent", { left: "ULT", right: "UST" }), "No ULT or UST content for this verse to compare.");
  assert.equal(en("flowAlign.screen.noDualContent", names), "No AVD or NAV content for this verse to compare.");
  assert.equal(ar("flowAlign.screen.noDualContent", names), "لا يوجد محتوى AVD أو NAV لهذه الآية للمقارنة.");
  for (const key of ["dropEnglishHere", "dragHint", "clearGroupTooltip"]) {
    assert.doesNotMatch(en(`aligner.${key}`), /English/);
    assert.doesNotMatch(ar(`aligner.${key}`), /الإنجليزية/);
  }
});
