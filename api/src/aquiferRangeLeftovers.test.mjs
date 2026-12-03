// Unit tests for the Aquifer-range leftover selection (aquiferRangeLeftovers.ts),
// issue #959. Run from api/:
//   node --experimental-strip-types --no-warnings --test src/aquiferRangeLeftovers.test.mjs
//
// A book import with an Aquifer chapter range used to insert ONLY the Aquifer
// notes in those chapters, so any en_tn row no Aquifer note claimed (chapter
// intros, verse-range rows like 1:43-44 that the per-reference join never sees)
// was dropped. These tests drive the real converter and check the leftovers.

import { test } from "node:test";
import assert from "node:assert/strict";
import { convertAquiferBook } from "./aquiferConvert.ts";
import { parseTsv } from "./importParsers.ts";
import { unclaimedEnRows, enRowsToTsv } from "./aquiferRangeLeftovers.ts";

const en = (Reference, ID, Quote, Note = "n", SupportReference = "") => ({
  Reference, ID, Tags: "", SupportReference, Quote, Occurrence: Quote ? "1" : "", Note,
});
const aq = (title, ref, quote) => ({
  content_id: `c-${title}`,
  title,
  index_reference: "",
  content: `<p><strong><span style='direction: ltr;'>${quote}</span></strong></p><p>ترجمة</p>`,
  associations: { passage: [{ start_ref_usfm: ref, end_ref_usfm: ref }] },
});
const ids = (rows) => rows.map((r) => r.ID);

// MRK-shaped fixture: chapter intro, a matched verse note, and a 1:43-44 range
// row next to an Aquifer note at 1:43 the join cannot pair with it.
const enRows = [
  en("front:intro", "bk01", "", "book intro"),
  en("1:intro", "c6ep", "", "chapter intro"),
  en("1:1", "m001", "Ἀρχὴ"),
  en("1:43-44", "iw7t", "ἐμβριμησάμενος"),
  en("13:1", "x013", "λίθοι"),
];
const aqItems = [
  aq("مرقس 1:1 (#1)", "MRK 1:1", "Ἀρχὴ"),
  aq("مرقس 1:43 (#1)", "MRK 1:43", "ἐμβριμησάμενος"),
];

test("chapter intro and 1:43-44 range row are selected; the matched row is not", () => {
  const { notes } = convertAquiferBook(aqItems, enRows);
  const at143 = notes.find((n) => n.ref === "1:43");
  assert.equal(at143.enId, null, "the 1:43 Aquifer note never sees the 1:43-44 row");
  assert.equal(notes.find((n) => n.ref === "1:1").enId, "m001");

  const left = unclaimedEnRows(enRows, [{ chapterStart: 1, chapterEnd: 12, notes }]);
  assert.deepEqual(ids(left), ["c6ep", "iw7t"]);
});

test("rows outside every Aquifer range are never selected (book intro, ch 13)", () => {
  const { notes } = convertAquiferBook(aqItems, enRows);
  const left = unclaimedEnRows(enRows, [{ chapterStart: 1, chapterEnd: 12, notes }]);
  assert.ok(!ids(left).includes("bk01"));
  assert.ok(!ids(left).includes("x013"));
});

test("an out-of-range note's enId does not hide an in-range row", () => {
  // The caller passes only each range's own notes; a note outside the range is
  // not inserted, so its claim must not count.
  const inRange = [{ enId: "m001" }];
  const left = unclaimedEnRows(enRows, [{ chapterStart: 1, chapterEnd: 12, notes: inRange }]);
  assert.deepEqual(ids(left), ["c6ep", "iw7t"]);
});

test("a claim in one Aquifer range counts for another, and no row is selected twice", () => {
  const rows = [
    en("1:intro", "c6ep", ""),
    en("2:intro", "zhb5", ""),
    en("5:1", "r501", "x"),
    en("5:1", "r501", "dup id, first wins"),
  ];
  const left = unclaimedEnRows(rows, [
    { chapterStart: 1, chapterEnd: 2, notes: [{ enId: "r501" }] },
    { chapterStart: 5, chapterEnd: 5, notes: [{ enId: null }] },
    { chapterStart: 1, chapterEnd: 1, notes: [] }, // overlapping range: still once
  ]);
  assert.deepEqual(ids(left), ["c6ep", "zhb5"]);
});

test("no Aquifer ranges means no leftovers", () => {
  assert.deepEqual(unclaimedEnRows(enRows, []), []);
});

test("enRowsToTsv round-trips through parseTsv with the columns insertTnRows reads", () => {
  const rows = [
    en("1:intro", "c6ep", "", "# Mark 1\\n\\nintro text"),
    en("1:43-44", "iw7t", "ἐμβριμησάμενος & ἐξέβαλεν", "a **note**", "rc://*/ta/man/translate/figs-x"),
  ];
  const { rows: parsed } = parseTsv(enRowsToTsv(rows));
  assert.deepEqual(parsed, rows);
  assert.equal(enRowsToTsv([]), null);
});
