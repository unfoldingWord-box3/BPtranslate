/**
 * The line Rapid check shows right after Redo with AI is pressed (#971).
 * `skipped` is the "Skipped: N (reasons)." sentence, empty when every note was
 * sent.
 */
export function redoStartText(p: { started: number; startedText: string; skipped: string; failure: string | null }): string {
  return [p.startedText, p.skipped, p.failure].filter(Boolean).join(" ");
}
