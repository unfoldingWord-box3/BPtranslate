// Lint findings were always English, and their punctuation and brackets were
// misplaced in the Arabic interface (#982).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import i18next from "i18next";
import { LINT_CHECKS, LINT_MESSAGES, lintTnRows } from "../../../api/src/lint.ts";
import { lintCheckText, lintMessageText } from "./lintText.ts";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const locale = (code) => ({ translation: JSON.parse(read(`i18n/locales/${code}.json`)) });
const resources = { en: locale("en"), ar: locale("ar"), fa: { translation: {} } };
const inLanguage = async (lng) => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng, fallbackLng: "en", resources, interpolation: { escapeValue: false } });
  return i18n;
};
const en = await inLanguage("en");
const ar = await inLanguage("ar");
// Right to left, and without these strings: i18next falls back to English.
const fa = await inLanguage("fa");

// Values for each message, including text that i18next could mistake for its
// own {{variable}} and $t(nesting) syntax.
const VALUES = {
  bracketCloseUnmatched: { token: "]]", pos: 5 },
  bracketOpenUnmatched: { token: "[", pos: 1234 },
  bracketSizeMismatch: { open: "[", openPos: 1, close: "]]", closePos: 8 },
  altLabelNoPunctuation: {},
  referenceFormat: { ref: "1:1- <b> & {{ref}} $t(common.save)" },
  supportReferenceFormat: { link: "rc:/figs {{link}} $t(common.save)" },
  adaptedNote: {},
  footnoteUnclosed: { n: 2 },
  footnoteExtraClose: { n: 1 },
  gluedAlignment: {},
};
const finding = (code) => ({ code, values: VALUES[code], message: LINT_MESSAGES[code](VALUES[code]) });

test("the sample values cover every message the server can send", () => {
  assert.deepEqual(Object.keys(VALUES).sort(), Object.keys(LINT_MESSAGES).sort());
});

test("English reads exactly like the server's own message, for every message and check", () => {
  for (const code of Object.keys(LINT_MESSAGES)) {
    assert.equal(en.exists(`lintFindings.message.${code}`), true, code);
    assert.equal(lintMessageText(finding(code), en).children, LINT_MESSAGES[code](VALUES[code]));
  }
  for (const [checkCode, check] of Object.entries(LINT_CHECKS)) {
    assert.equal(en.exists(`lintFindings.check.${checkCode}`), true, checkCode);
    assert.equal(lintCheckText({ checkCode, check }, en).children, check);
  }
});

test("note text is put in as it is, and an unclosed $t( in it cannot freeze the page", () => {
  // i18next's own $t(nesting) scan takes twice as long for each letter here. The
  // shorter word in English comes first so that a return of the fault fails
  // instead of hanging: the Arabic sentences have no quote mark to stop the scan.
  const stuck = (letters) => `$t(${"a".repeat(letters)}`;
  for (const value of [stuck(24), stuck(40), "$& $1 $$ {{ref}} {{link}} $t(common.save)"]) {
    for (const [code, name] of [["referenceFormat", "ref"], ["supportReferenceFormat", "link"]]) {
      const values = { [name]: value };
      const message = LINT_MESSAGES[code](values);
      const started = performance.now();
      const english = lintMessageText({ code, values, message }, en).children;
      const ms = performance.now() - started;
      assert.ok(ms < 200, `${code} took ${Math.round(ms)} ms`);
      assert.equal(english, message);
      assert.ok(lintMessageText({ code, values, message }, ar).children.includes(`\u2066${value}\u2069`));
    }
  }
});

test("Arabic is translated, and Latin text and brackets are held left to right", () => {
  const outsideIsolates = (s) => s.replace(/\u2066[^\u2069]*\u2069/g, "");
  for (const code of Object.keys(LINT_MESSAGES)) {
    const { children: text, dir } = lintMessageText(finding(code), ar);
    assert.match(text, /[\u0600-\u06FF]/, code);
    assert.doesNotMatch(outsideIsolates(text), /[A-Za-z[\]{}\\]/, code);
    assert.equal(dir, "auto");
    for (const v of Object.values(VALUES[code])) assert.ok(text.includes(`\u2066${v}\u2069`), `${code}: ${v}`);
  }
  for (const [checkCode, check] of Object.entries(LINT_CHECKS)) {
    const { children: text } = lintCheckText({ checkCode, check }, ar);
    assert.match(text, /[\u0600-\u06FF]/, checkCode);
    assert.doesNotMatch(outsideIsolates(text), /[A-Za-z]/, checkCode);
  }
});

test("a code the browser does not know, or has no translation for, shows the server's English left to right", () => {
  const message = "Something new in {{ref}} $t(common.save).";
  assert.deepEqual(lintMessageText({ code: "futureCode", values: {}, message }, ar), { children: message, dir: "ltr" });
  assert.deepEqual(lintCheckText({ checkCode: "futureCheck", check: "99. New" }, ar), { children: "99. New", dir: "ltr" });
  const known = finding("referenceFormat");
  assert.deepEqual(lintMessageText(known, fa), { children: known.message, dir: "ltr" });
});

test("a finding without a code shows its text as it is, laid out by its own language", () => {
  for (const message of ["Adapted from 2 Kings 18:13; verify Hebrew.", "تحقق من الاقتباس."]) {
    assert.deepEqual(lintMessageText({ message }, ar), { children: message, dir: "auto" });
  }
  assert.deepEqual(lintCheckText({ check: "6. Reference" }, ar), { children: "6. Reference", dir: "ltr" });
});

test("a stored review reason is free text, but its check name is still translated", () => {
  const row = { id: "ab12", chapter: 1, verse: 1, ref_raw: "1:1", review_kind: "quote", review_reason: "Verify." };
  const [issue] = lintTnRows([row]);
  assert.equal(lintMessageText(issue, ar).children, "Verify.");
  assert.match(lintCheckText(issue, ar).children, /[\u0600-\u06FF]/);
});

test("both lint lists use the translated text", () => {
  for (const file of ["components/BookLintIndicator.tsx", "components/flows/BooksScreen.tsx"]) {
    const src = read(file);
    assert.match(src, /lintMessageText\(/, file);
    assert.doesNotMatch(src, /(?<!\$)\{(?:i|issue)\.(?:message|check)\}/, file);
  }
});
