// i18next looks for its own $t(nesting) in every finished sentence. Stored text
// with an unclosed "$t(" and a long word took twice as long for each letter, and
// froze the page (#985).

import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The app's own set-up, not a copy. Vite imports JSON as it is; Node needs help.
registerHooks({
  load: (url, context, nextLoad) =>
    url.endsWith(".json")
      ? { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")}`, shortCircuit: true }
      : nextLoad(url, context),
});
const { default: i18n } = await import("./index.ts");
const en = i18n.getFixedT("en");
const ar = i18n.getFixedT("ar");

const KEY = "flowVerse.detail.supportRefNotTa";
const EN = (ref) => `Support reference "${ref}" is not a recognised tA article.`;
// U+2066 … U+2069 keep a reference such as $abc in its stored order (#973).
const AR = (ref) => `مرجع الدعم "\u2066${ref}\u2069" ليس مقالًا معروفًا في أكاديمية الترجمة.`;

test("an unclosed $t( in stored text cannot freeze the page", () => {
  // One test, shortest first: a return of the fault fails on 24 letters (about a
  // second) and never reaches 40, which would hang the suite.
  for (const letters of [24, 40, 20_000]) {
    const ref = `$t(${"a".repeat(letters)}`;
    for (const [t, sentence] of [[en, EN], [ar, AR]]) {
      const started = performance.now();
      const text = t(KEY, { ref });
      const ms = performance.now() - started;
      assert.ok(ms < 200, `${letters} letters took ${Math.round(ms)} ms`);
      assert.equal(text, sentence(ref));
    }
  }
});

test("stored text that looks like i18next's own syntax is shown as it is", () => {
  for (const ref of ["$t(common.save)", "{{ref}}", "$& $1 $$", "\u0000a(b) 'c' <d>"]) {
    assert.equal(en(KEY, { ref }), EN(ref));
    assert.equal(ar(KEY, { ref }), AR(ref));
  }
});

test("names, counts and plurals still fill in", () => {
  assert.equal(en(KEY, { ref: "figs-metaphor" }), EN("figs-metaphor"));
  assert.equal(ar(KEY, { ref: "figs-metaphor" }), AR("figs-metaphor"));
  const status = { book: "ZEC" };
  assert.equal(en("topbar.status.issuesToCleanUp", { ...status, count: 1 }), "ZEC — 1 issue to clean up");
  assert.equal(en("topbar.status.issuesToCleanUp", { ...status, count: 5 }), "ZEC — 5 issues to clean up");
  assert.equal(ar("topbar.status.issuesToCleanUp", { ...status, count: 3 }), "ZEC — 3 مشكلات بحاجة إلى تنظيف");
  assert.equal(ar("topbar.status.issuesToCleanUp", { ...status, count: 100 }), "ZEC — 100 مشكلة بحاجة إلى تنظيف");
});
