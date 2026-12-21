// Decides when a Help panel search counts as "found nothing" and is worth
// keeping (issue #547). Search runs per keystroke, so a query is reported only
// after the box has been left alone for MISS_SETTLE_MS, and once per panel
// session. Used by HelpDrawer's search box only: Ask AI text is never recorded.
import { normalizeText, tokenize } from "./search.ts";

export const MISS_SETTLE_MS = 2000;
/** Longer text is a pasted passage, not a topic (the server refuses it too). */
export const MISS_MAX_CHARS = 100;

export function createMissRecorder(send: (query: string, lang: string) => void) {
  const sent = new Set<string>();
  return {
    /** Call on every change of the box; the returned function cancels a pending report. */
    watch(rawQuery: string, hitCount: number, lang: string): (() => void) | undefined {
      const query = rawQuery.trim();
      // No token = nothing was really searched for ("?!", "x y").
      if (hitCount > 0 || query.length > MISS_MAX_CHARS || tokenize(query).length === 0) return undefined;
      const key = `${lang}:${normalizeText(query).replace(/\s+/g, " ")}`;
      if (sent.has(key)) return undefined;
      const timer = setTimeout(() => {
        sent.add(key);
        send(query, lang);
      }, MISS_SETTLE_MS);
      return () => clearTimeout(timer);
    },
    /** A new panel session: the same search counts again. */
    reset() {
      sent.clear();
    },
  };
}
