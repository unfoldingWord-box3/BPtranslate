// English (en_tn) rows that a book import's Aquifer chapter ranges would
// otherwise drop (issue #959).
//
// In an Aquifer range the import inserts only the converted Aquifer notes. The
// converter joins per reference, so an en_tn row no Aquifer note claims never
// reaches D1: chapter intros, and verse-range rows like 1:43-44 that an Aquifer
// note at 1:43 cannot see (that note comes out "unmatched" with enId null). The
// importer inserts these leftovers as ordinary English rows before the Aquifer
// notes. The join itself is left alone.
//
// Pure (no D1) so it is unit-tested in aquiferRangeLeftovers.test.mjs.

import type { EnRow } from "./aquiferConvert.ts";
import { refParts } from "./importParsers.ts";

/**
 * en_tn rows whose chapter falls in any Aquifer range and whose ID no note
 * inserted for any of those ranges carries as `enId`. Pass each range with
 * ONLY the notes that will be inserted for it: a converted note outside every
 * range is never inserted, so its claim must not hide an in-range row. Each ID
 * is returned at most once (first row wins, as in insertTnRows), however many
 * ranges cover it. Rows keep en_tn file order.
 */
export function unclaimedEnRows(
  enRows: EnRow[],
  ranges: Array<{ chapterStart: number; chapterEnd: number; notes: Array<{ enId: string | null }> }>,
): EnRow[] {
  if (ranges.length === 0) return [];
  const claimed = new Set<string>();
  for (const r of ranges) for (const n of r.notes) if (n.enId) claimed.add(n.enId);
  const seen = new Set<string>();
  const out: EnRow[] = [];
  for (const row of enRows) {
    if (!row.ID || claimed.has(row.ID) || seen.has(row.ID)) continue;
    const [ch] = refParts(row.Reference);
    if (!ranges.some((r) => ch >= r.chapterStart && ch <= r.chapterEnd)) continue;
    seen.add(row.ID);
    out.push(row);
  }
  return out;
}

const EN_TN_COLUMNS = ["Reference", "ID", "Tags", "SupportReference", "Quote", "Occurrence", "Note"] as const;

/**
 * Serialize rows back to en_tn TSV so they can go through insertTnRows (which
 * takes raw TSV). Lossless for rows that came from parseTsv: their cells hold
 * no tab or newline (parseTsv split on those). Null when there is nothing to insert.
 */
export function enRowsToTsv(rows: EnRow[]): string | null {
  if (rows.length === 0) return null;
  return [EN_TN_COLUMNS.join("\t"), ...rows.map((r) => EN_TN_COLUMNS.map((c) => r[c]).join("\t"))].join("\n") + "\n";
}
