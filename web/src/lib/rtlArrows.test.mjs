// Guards for the Arabic interface on the flows screens and admin desk (#965):
// "back" and "next" arrows mirror, text that can be in another language than the
// interface sets its own direction, and Observe never shows a raw status code.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel) => readFileSync(path.join(repoRoot, rel), "utf8");
const FLOWS = "web/src/components/flows";

test("every left/right arrow icon on the flows screens mirrors in a right-to-left interface", () => {
  const files = readdirSync(path.join(repoRoot, FLOWS)).filter((f) => f.endsWith(".tsx")).map((f) => `${FLOWS}/${f}`);
  const unflipped = [];
  let seen = 0;
  for (const file of [...files, "web/src/components/ArticleWorkspace.tsx"]) {
    const src = read(file);
    for (const m of src.matchAll(/<(?:Chevron(?:Left|Right)|Arrow(?:Back|Forward)|MenuOpen)Icon\b[\s\S]*?\/>/g)) {
      seen++;
      if (!/chevronFlip|direction === "rtl"/.test(m[0])) {
        unflipped.push(`${file}:${src.slice(0, m.index).split("\n").length}`);
      }
    }
  }
  assert.ok(seen >= 30, `Parser rot: found only ${seen} arrow icons`);
  assert.deepEqual(unflipped, [], "add sx={chevronFlip} (see TranslateScriptureScreen.tsx)");
});

test("source-language text on Questions, Notes and Words sets its own direction", () => {
  for (const [file, expr, count] of [
    ["TranslateQuestionsScreen.tsx", "{sourceText}", 1],
    ["TranslateQuestionsScreen.tsx", '{unescapeNewlines(r?.question) || "—"}', 2],
    ["TranslateNotesScreen.tsx", "{unescapeNewlines(englishNote)}", 1],
    ["TranslateWordsScreen.tsx", "{sourceTitle}\n", 1],
  ]) {
    const before = read(`${FLOWS}/${file}`).split(expr).slice(0, -1);
    assert.equal(before.length, count, `Parser rot: ${expr} in ${file}`);
    for (const chunk of before) {
      const tag = chunk.slice(chunk.lastIndexOf("<Typography"));
      assert.match(tag, /dir=("auto"|\{[^}]*"auto")/, `${expr} in ${file} needs dir="auto"`);
    }
  }
});

test("Observe has a label in every language for each context pack status", () => {
  const union = read("api/src/contextExportLib.ts").match(/export type ContextExportStatus =([^;]*);/);
  assert.ok(union, "Parser rot: ContextExportStatus not found");
  const statuses = [...union[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(statuses.length >= 6, "Parser rot: ContextExportStatus parse");
  const screen = read(`${FLOWS}/ObserveScreen.tsx`);
  const map = screen.match(/const CONTEXT_PACK_LABEL_KEYS[^{]*\{([^}]*)\}/)[1];
  // "never" is what GET /export-status sends before the first export.
  for (const status of [...statuses, "never"]) {
    const key = map.match(new RegExp(`\\b${status}: "([^"]+)"`))?.[1];
    assert.ok(key, `ObserveScreen has no label for "${status}"`);
    for (const lang of ["en", "ar"]) {
      const label = key.split(".").reduce((o, k) => o?.[k], JSON.parse(read(`web/src/i18n/locales/${lang}.json`)));
      assert.ok(label, `${lang}.json is missing ${key}`);
    }
  }
  assert.doesNotMatch(screen, /`\$\{contextPack\.status\}/, "the status chip must show the label, not the raw code");
});
