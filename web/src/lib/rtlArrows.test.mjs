// Guards for the Arabic interface on the flows screens, admin desk and classic screens (#965, #973, #974, #988, #990, #991):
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

// Classic screens outside flows/.
const CLASSIC = [
  "TopBar",
  "ArticleWorkspace", "PreferencesWorkspace", "TemplateWorkspace", "SideBySideAligner", "BookLintIndicator", "PanelChrome",
].map((name) => `web/src/components/${name}.tsx`);

test("every left/right arrow icon on the flows and listed classic screens mirrors in a right-to-left interface", () => {
  const files = readdirSync(path.join(repoRoot, FLOWS)).filter((f) => f.endsWith(".tsx")).map((f) => `${FLOWS}/${f}`);
  const unflipped = [];
  let seen = 0;
  for (const file of [...files, ...CLASSIC]) {
    const src = read(file);
    const found = [...src.matchAll(/<(?:Chevron(?:Left|Right)|KeyboardArrow(?:Left|Right)|Navigate(?:Before|Next)|Arrow(?:Back|Forward)|MenuOpen)Icon\b[\s\S]*?\/>/g)];
    if (CLASSIC.includes(file)) assert.ok(found.length > 0, `Parser rot: no arrow icon found in ${file}`);
    for (const m of found) {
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

test("Observe has a label in every language for each workspace slot status", () => {
  const check = read("api/migrations/0058_workspaces_registry.sql").match(/CHECK \(status IN \(([^)]*)\)\)/);
  assert.ok(check, "Parser rot: workspaces.status CHECK not found");
  const statuses = [...check[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(statuses.length >= 5, "Parser rot: workspaces.status parse");
  const screen = read(`${FLOWS}/ObserveScreen.tsx`);
  const map = screen.match(/const POOL_STATUS_LABEL_KEYS[^{]*\{([^}]*)\}/)?.[1] ?? "";
  for (const status of statuses) {
    const key = map.match(new RegExp(`\\b${status}: "([^"]+)"`))?.[1];
    assert.ok(key, `ObserveScreen has no label for "${status}"`);
    for (const lang of ["en", "ar"]) {
      const label = key.split(".").reduce((o, k) => o?.[k], JSON.parse(read(`web/src/i18n/locales/${lang}.json`)));
      assert.ok(label, `${lang}.json is missing ${key}`);
    }
  }
  assert.doesNotMatch(screen, /`\$\{s\.status\}/, "the slot chip must show the label, not the raw code");
});

test("Observe's code snippets read left to right in a right-to-left interface", () => {
  const tags = [...read(`${FLOWS}/ObserveScreen.tsx`).matchAll(/<code\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(tags.length >= 4, "Parser rot: <code> not found");
  for (const tag of tags) assert.match(tag, /dir="ltr"/);
});

test("the note type chips read left to right in a right-to-left interface", () => {
  for (const [file, expr] of [
    ["TranslateNotesScreen.tsx", "{typeLabelOf(slug)}\n"],
    ["ReviewRail.tsx", "{item.typeLabel}\n"],
  ]) {
    const before = read(`${FLOWS}/${file}`).split(expr).slice(0, -1);
    assert.equal(before.length, 1, `Parser rot: ${expr} in ${file}`);
    const tag = before[0].slice(before[0].lastIndexOf("<Box"));
    assert.match(tag, /dir="ltr"/, `the type chip in ${file} needs dir="ltr", or $abc shows as abc$`);
  }
});

test("support references and note types read left to right in a right-to-left interface", () => {
  // Each of these showed $abc as abc$ in the Arabic interface (#988).
  for (const [file, expr] of [
    ["flows/ReviewSourceStrip.tsx", "{supportReference}"],
    ["flows/ReviewRail.tsx", "{o.label}"],
    ["flows/TranslateNotesScreen.tsx", "{o.label}"],
    ["flows/NotesRapidCheck.tsx", "{r.typeLabel}"],
    ["flows/StyleScreen.tsx", "{ex.support_reference}"],
    ["PreferencesWorkspace.tsx", "{ex.support_reference}"],
    // The classic note card's picker: its chip and its options.
    ["CatalogPicker.tsx", "{shown}"],
    ["CatalogPicker.tsx", "{display ? display(opt) : opt}"],
  ]) {
    const src = read(`web/src/components/${file}`);
    const isolated = src.split(`<bdi dir="ltr">${expr}</bdi>`).length - 1;
    assert.equal(isolated, 1, `${expr} in ${file} needs <bdi dir="ltr">, or $abc shows as abc$`);
  }
  // The filters' menu items are flex rows, which drop a space between children.
  for (const file of ["ReviewRail.tsx", "TranslateNotesScreen.tsx"]) {
    assert.match(read(`${FLOWS}/${file}`), /<span>\s*<bdi dir="ltr">\{o\.label\}<\/bdi> \(\{o\.count\}\)\s*<\/span>/);
  }
  // The picker's text box, while it holds a value: its placeholder is translated.
  assert.match(read("web/src/components/CatalogPicker.tsx"), /dir: params\.inputProps\.value \? "ltr" : undefined/);
  // Inside a sentence, where there is no element to set a direction on.
  assert.match(read(`${FLOWS}/TranslateNotesScreen.tsx`), /typeFilter \? isolate\(typeLabelOf\(typeFilter\)\) : null/);
  assert.match(read("web/src/components/NoteCard.tsx"), /noTemplateFor", \{ ref: isolate\(shortSupport\(supportRef\)\)/);
  // A template's label is a support reference or the translated "(built-in)", so its direction follows the text.
  for (const [file, count] of [["flows/CurateScreen.tsx", 1], ["TemplateWorkspace.tsx", 2]]) {
    const labels = read(`web/src/components/${file}`).match(/<bdi>\{templateSupportLabel\([^}]*\)\}<\/bdi>/g) ?? [];
    assert.equal(labels.length, count, `the template labels in ${file} need <bdi>`);
  }
});

test("the last support references read left to right in a right-to-left interface", () => {
  // Read from the code in #990: each could show $abc as abc$.
  const notes = read(`${FLOWS}/TranslateNotesScreen.tsx`);
  for (const key of ["noTypeNotes", "noTypeNotesKeepGoing"]) {
    assert.match(notes, new RegExp(`"flowTranslate\\.${key}", \\{\\s*type: isolate\\(typeLabelOf\\(typeFilter\\)\\)`), key);
  }
  // An unsaved template is named by its support reference or by the translated
  // "(built-in)", so the direction follows the text.
  const sync = read("web/src/components/SyncStatusBar.tsx");
  const names = sync.split("formatDraftMeta(d.meta, t)").length - 1;
  assert.equal(names, 3, "Parser rot: unsaved names in SyncStatusBar.tsx");
  assert.equal(sync.split("<bdi>{formatDraftMeta(d.meta, t)}</bdi>").length - 1, names, "unsaved names need <bdi>");
  // The conflict compare: both sides of the support reference, and no other field.
  const compare = read("web/src/components/ConflictCompare.tsx");
  assert.match(compare, /field === "support_reference" \? <bdi dir="ltr">\{value\}<\/bdi> : value/);
  assert.match(compare, /\{f\.mine \? fieldValue\(f\.field, f\.mine\)/);
  assert.match(compare, /theirsBody\(f\.theirs, f\.field\)/);
});

test("the article picker's empty states read right in Arabic", () => {
  const src = read("web/src/components/CatalogPicker.tsx");
  assert.match(src, /noOptionsText=\{t\("dialogs\.catalogPicker\.noOptions"\)\}/);
  // The hint is a list of id prefixes ("figs-, translate-, …").
  assert.match(src, /placeholder=\{placeholder \? isolate\(placeholder\) :/);
});

test("the classic book and chapter pickers say in the interface language that nothing matches", () => {
  // Without the prop the list says "No options" in English (#991).
  const src = read("web/src/components/TopBar.tsx");
  const pickers = src.split("<Autocomplete<").length - 1;
  assert.equal(pickers, 2, "Parser rot: pickers in TopBar.tsx");
  assert.equal(src.split('noOptionsText={t("dialogs.catalogPicker.noOptions")}').length - 1, pickers);
});

test("the template editor's line sits on the pane that follows the page direction", () => {
  const src = read(`${FLOWS}/CurateEditor.tsx`);
  const from = src.indexOf("{/* LEFT: English source");
  const mid = src.indexOf("{/* RIGHT: editable target");
  assert.ok(from > 0 && mid > from, "Parser rot: source and target panes not found");
  const tag = (at) => src.slice(at).match(/<Box\b[\s\S]*?\n {12}>|<Box\b[^\n]*>/)[0];
  // The source pane is forced left to right, so its own "end" side is the outer edge in Arabic.
  assert.doesNotMatch(tag(from), /borderInline/);
  assert.match(tag(mid), /borderInlineStart/);
});
