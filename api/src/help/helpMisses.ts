// Help searches that found nothing (issue #547, migration 0091): what may be
// stored, the admin list, and the 90-day purge. Rows hold the searched words,
// the guide language and the time; never who searched, never Ask AI text, and
// the words are never logged.

import { HELP_KB } from "./helpKb.generated.ts";
import { isMissingSchemaError } from "./helpBudget.ts";

export const MISS_RETENTION_DAYS = 90;
export const MAX_MISS_CHARS = 100;
/** Rows a workspace accepts in any 24 hours, so a loop can't fill the table. */
export const MAX_MISSES_PER_DAY = 200;
const MISS_LIST_LIMIT = 50;

export interface HelpSearchMiss {
  query: string;
  lang: string;
  count: number;
  lastAt: number;
}

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
const retentionCutoff = (now: Date) => seconds(now) - MISS_RETENTION_DAYS * 86_400;

/** The row to store, or the reason the request is refused. */
export function parseMiss(body: unknown): { query: string; lang: string } | string {
  if (!body || typeof body !== "object") return "body must be a JSON object";
  const { query: raw, lang } = body as Record<string, unknown>;
  if (typeof lang !== "string" || !Object.prototype.hasOwnProperty.call(HELP_KB, lang)) return "lang must be a guide language";
  if (typeof raw !== "string" || raw.length > MAX_MISS_CHARS) return `query must be a string of at most ${MAX_MISS_CHARS} characters`;
  // Only what groups repeats together; admins read this text, so no search folding.
  // Invisible direction marks go: they split repeats and can disguise the text.
  const query = raw.normalize("NFC").replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  if (query.length < 2 || !/[\p{L}\p{N}]/u.test(query)) return "query must hold at least 2 characters and a letter or number";
  return { query, lang };
}

/** False when nothing was stored: the day's cap is reached, or no table yet. */
export async function recordMiss(db: D1Database, miss: { query: string; lang: string }, now: Date): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `INSERT INTO help_search_misses (query, lang, created_at)
         SELECT ?1, ?2, ?3
          WHERE (SELECT COUNT(*) FROM help_search_misses WHERE created_at > ?3 - 86400) < ?4`,
      )
      .bind(miss.query, miss.lang, seconds(now), MAX_MISSES_PER_DAY)
      .run();
    return r.meta.changes > 0;
  } catch (e) {
    if (isMissingSchemaError(e)) return false;
    throw e;
  }
}

/** Most common first. The age filter holds even if a purge was missed. */
export async function listMisses(db: D1Database, now: Date): Promise<{ misses: HelpSearchMiss[]; notMigrated: boolean }> {
  try {
    const { results } = await db
      .prepare(
        `SELECT query, lang, COUNT(*) AS count, MAX(created_at) AS lastAt
           FROM help_search_misses
          WHERE created_at >= ?1
          GROUP BY query, lang
          ORDER BY count DESC, lastAt DESC, query
          LIMIT ?2`,
      )
      .bind(retentionCutoff(now), MISS_LIST_LIMIT)
      .all<HelpSearchMiss>();
    return { misses: results, notMigrated: false };
  } catch (e) {
    if (isMissingSchemaError(e)) return { misses: [], notMigrated: true };
    throw e;
  }
}

/** Daily cron, once per workspace. Never throws: the other cron work must go on. */
export async function purgeOldHelpMisses(db: D1Database, now: Date = new Date()): Promise<void> {
  try {
    await db.prepare(`DELETE FROM help_search_misses WHERE created_at < ?1`).bind(retentionCutoff(now)).run();
  } catch (e) {
    if (isMissingSchemaError(e)) return;
    console.error("help search misses purge failed", e instanceof Error ? e.message : String(e));
  }
}
