// The words of a lint finding in the interface language. The server
// (api/src/lint.ts) sends its English text plus a stable code and values; the
// locales hold the same sentence under lintFindings.*.

import type { i18n as I18n } from "i18next";
import type { BookLintIssue } from "../sync/api";

/** Props for the <bdi> that shows the text, so that its punctuation and
 *  brackets stay in place inside a line that runs the other way. */
export interface LintBdiProps {
  children: string;
  dir: "ltr" | "auto";
}

// Only a string in the active language counts: falling back to the English
// locale would lay an English sentence out right to left in Urdu or Persian.
//
// The values are filled in here, not by i18n.t: they hold note text, and
// i18next scans the finished sentence for $t(nesting) with an expression that
// freezes the page on an unclosed "$t(" followed by a long word.
function translated(i18n: I18n, key: string, values: BookLintIssue["values"] = {}): string | null {
  const template: unknown = i18n.getResource(i18n.language, "translation", key);
  if (typeof template !== "string" || !template) return null;
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (slot, name: string) => String(values[name] ?? slot));
}

export function lintCheckText(issue: Pick<BookLintIssue, "check" | "checkCode">, i18n: I18n): LintBdiProps {
  const text = issue.checkCode ? translated(i18n, `lintFindings.check.${issue.checkCode}`) : null;
  return text === null ? { children: issue.check, dir: "ltr" } : { children: text, dir: "auto" };
}

export function lintMessageText(issue: Pick<BookLintIssue, "message" | "code" | "values">, i18n: I18n): LintBdiProps {
  // No code: free text a person or an import stored, in any language.
  if (!issue.code) return { children: issue.message, dir: "auto" };
  const text = translated(i18n, `lintFindings.message.${issue.code}`, issue.values);
  return text === null ? { children: issue.message, dir: "ltr" } : { children: text, dir: "auto" };
}
