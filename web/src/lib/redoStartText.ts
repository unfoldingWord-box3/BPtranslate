/**
 * The line Rapid check shows right after Redo with AI is pressed (#971).
 * `skipped` is the "Skipped: N (reasons)." sentence, empty when every note was
 * sent. When no job was started, only the reasons are given.
 */
export function redoStartText(p: { started: number; startedText: string; skipped: string; failure: string | null }): string {
  return [p.started > 0 ? p.startedText : "", p.skipped, p.failure].filter(Boolean).join(" ");
}
