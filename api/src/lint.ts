// Flag/escalate lint for the bible-editor side — the DCS checks that the export
// normalizers CANNOT auto-fix because they need a human decision. Run pre-export
// (escalate integrity issues to system_alerts) and on demand via
// GET /api/books/:book/lint (the in-app per-book "issues to clean up" flag).
//
// The Worker can't run DCS's Python validators, so this is a focused TS port of
// the judgement-call subset of validate_tn_files.py / validate_usfm_files.py:
//   TN: unmatched/mismatched square brackets (13), an Alternate-translation label
//       with no sentence terminator before it (12), a malformed Reference (6), a
//       malformed rc:// SupportReference (7).
//   USFM: unbalanced \f / \f* footnotes (6), missing verses (5).
// The MECHANICAL checks (formatting, trailing \n, straight quotes, label spacing,
// reference order, ids, occurrence) are auto-fixed at export and are NOT linted
// here. See docs/export-validation-cleanup.md.

import type { TnRow, VerseRow } from "./types";
import { parseVerseContentJson } from "./contentJson.ts";
import { parseRefOrderKey } from "./tsvFormat.ts";

export type IssueBucket = "flag" | "escalate";

export interface LintIssue {
  check: string; // DCS check name
  bucket: IssueBucket; // flag = human decision in-app; escalate = admin banner
  ref: string; // chapter:verse (or chapter) for navigation
  rowId?: string; // TN row id (for jump-to-note)
  message: string;
  // For the web app to show the finding in the reader's language: a stable code
  // for the check, and one for the message with the values in it. `code` and
  // `values` are absent when the message is free text (a stored review reason).
  checkCode: LintCheckCode;
  code?: LintMessageCode;
  values?: Record<string, string | number>;
}

// Check code -> DCS check name. Like the message codes below, these codes are
// keys in the web locales (lintFindings.check.*, lintFindings.message.*): don't
// rename one, and give a new one its en and ar text (web lintText.test.mjs).
export const LINT_CHECKS = {
  reference: "6. Reference",
  supportReference: "7. SupportReference",
  pairedBracket: "13. Paired Square Bracket",
  alternateLabel: "12. Alternate translation Label",
  adaptedNote: "Adapted note — verify",
  footnote: "6. Footnote Syntax",
  gluedAlignment: "Glued alignment",
} as const;
export type LintCheckCode = keyof typeof LINT_CHECKS;

// Message code -> the English message, built from its values.
export const LINT_MESSAGES = {
  bracketCloseUnmatched: (v: { token: string; pos: number }) =>
    `Closing bracket '${v.token}' at character ${v.pos} has no matching opening bracket.`,
  bracketOpenUnmatched: (v: { token: string; pos: number }) =>
    `Opening bracket '${v.token}' at character ${v.pos} has no matching closing bracket.`,
  bracketSizeMismatch: (v: { open: string; openPos: number; close: string; closePos: number }) =>
    `Opening bracket '${v.open}' at character ${v.openPos} is closed by '${v.close}' at character ${v.closePos}; bracket sizes must match.`,
  altLabelNoPunctuation: (_: Record<string, never>) =>
    "An 'Alternate translation' label has no sentence punctuation before it.",
  referenceFormat: (v: { ref: string }) => `Reference '${v.ref}' is not a valid format.`,
  supportReferenceFormat: (v: { link: string }) => `SupportReference '${v.link}' is not a valid rc:// link.`,
  adaptedNote: (_: Record<string, never>) =>
    "Adapted from a parallel passage — verify the Hebrew quote and wording.",
  footnoteUnclosed: (v: { n: number }) => `${v.n} unclosed footnote(s) (\\f without \\f*).`,
  footnoteExtraClose: (v: { n: number }) => `${v.n} extra footnote close(s) (\\f* without \\f).`,
  gluedAlignment: (_: Record<string, never>) =>
    "alignment milestone x-content spans a maqqef/minus (two source words glued into one).",
};
export type LintMessageCode = keyof typeof LINT_MESSAGES;

type LintText = Required<Pick<LintIssue, "code" | "values" | "message">>;

function lintText<C extends LintMessageCode>(code: C, values: Parameters<(typeof LINT_MESSAGES)[C]>[0]): LintText {
  const build = LINT_MESSAGES[code] as (v: typeof values) => string;
  return { code, values, message: build(values) };
}

function lintCheck(checkCode: LintCheckCode): Pick<LintIssue, "check" | "checkCode"> {
  return { check: LINT_CHECKS[checkCode], checkCode };
}

const REFERENCE_RE = /^(?:front:intro|\d+:intro|\d+:front|\d+:\d+(?:[,-][\d,:-]*\d+)*)$/;
const SUPPORT_REFERENCE_RE = /^rc:\/\/[^/]+\/[^/]+\/[^/]+\/[^ \\]+$/;
const ALT_LABEL_RE = /Alternat(?:e|ive)( *)([Tt])ranslation/g;

// Port of validate_tn_files.py validate_paired_square_brackets. Returns the
// human-readable problems with `[ ]` nesting in a note.
function bracketProblems(note: string): LintText[] {
  const out: LintText[] = [];
  const stack: Array<{ len: number; pos: number }> = [];
  let i = 0;
  while (i < note.length) {
    const ch = note[i];
    if (ch !== "[" && ch !== "]") {
      i++;
      continue;
    }
    let j = i;
    while (j < note.length && note[j] === ch) j++;
    const runLen = j - i;
    const token = ch.repeat(runLen);
    if (ch === "[") {
      stack.push({ len: runLen, pos: i });
    } else if (stack.length === 0) {
      out.push(lintText("bracketCloseUnmatched", { token, pos: i + 1 }));
    } else {
      const open = stack.pop()!;
      if (open.len !== runLen) {
        out.push(
          lintText("bracketSizeMismatch", { open: "[".repeat(open.len), openPos: open.pos + 1, close: token, closePos: i + 1 }),
        );
      }
    }
    i = j;
  }
  for (const open of stack) {
    out.push(lintText("bracketOpenUnmatched", { token: "[".repeat(open.len), pos: open.pos + 1 }));
  }
  return out;
}

// Port of the JUDGEMENT-CALL subset of validate_alternate_translation_label:
// a label whose preceding text has no sentence terminator (the auto-fix can't
// know which punctuation belongs there). Spacing/spelling/case are auto-fixed at
// export, so they are not reported here.
function altLabelProblems(note: string): LintText[] {
  const out: LintText[] = [];
  for (const m of note.matchAll(ALT_LABEL_RE)) {
    const start = m.index ?? 0;
    if (start === 0) continue;
    const precedingTwo = note.slice(Math.max(0, start - 2), start);
    if (precedingTwo === "  ") continue; // double-space → auto-fixed at export
    if (!/^[^a-z] $/.test(precedingTwo)) {
      out.push(lintText("altLabelNoPunctuation", {}));
    }
  }
  return out;
}

export function lintTnRows(rows: TnRow[]): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const r of rows) {
    const ref = r.ref_raw;
    if (r.ref_raw && !REFERENCE_RE.test(r.ref_raw)) {
      issues.push({ ...lintCheck("reference"), bucket: "flag", ref, rowId: r.id, ...lintText("referenceFormat", { ref: r.ref_raw }) });
    }
    if (r.support_reference && !SUPPORT_REFERENCE_RE.test(r.support_reference)) {
      issues.push({ ...lintCheck("supportReference"), bucket: "flag", ref, rowId: r.id, ...lintText("supportReferenceFormat", { link: r.support_reference }) });
    }
    const note = r.note ?? "";
    for (const text of bracketProblems(note)) {
      issues.push({ ...lintCheck("pairedBracket"), bucket: "flag", ref, rowId: r.id, ...text });
    }
    for (const text of altLabelProblems(note)) {
      issues.push({ ...lintCheck("alternateLabel"), bucket: "flag", ref, rowId: r.id, ...text });
    }
    // Workflow-only review flag for adapted/migrated notes (review_kind set).
    // Not a DCS check — surfaces the human-verify queue in the same chip.
    // Use chapter:verse for the ref (ref_raw can be a stale/adapted range, and
    // jump-to-note loads the chapter parsed from this ref).
    if (r.review_kind) {
      issues.push({
        ...lintCheck("adaptedNote"),
        bucket: "flag",
        ref: `${r.chapter}:${r.verse}`,
        rowId: r.id,
        ...(r.review_reason == null ? lintText("adaptedNote", {}) : { message: r.review_reason }),
      });
    }
  }
  return issues;
}

// Count UNCLOSED footnotes in a verse's parsed nodes. usfm-js represents a
// whole footnote as ONE node `{ tag: "f", ... }`: a balanced `\f … \f*` carries
// a non-empty `endTag` ("f*"), an unclosed footnote has `endTag` "" / missing
// (its inner markers live in `content`, NOT as `\f*` text — so counting `\f*` in
// text would never see the close and would flag every normal footnote). Only a
// footnote node without an endTag is an integrity problem.
function footnoteDelta(nodes: unknown[]): number {
  let delta = 0;
  const walk = (list: unknown[]): void => {
    for (const node of list) {
      if (!node || typeof node !== "object") continue;
      const o = node as Record<string, unknown>;
      if (o["tag"] === "f") {
        const endTag = typeof o["endTag"] === "string" ? (o["endTag"] as string) : "";
        if (!endTag) delta += 1; // open footnote with no matching \f*
      }
      const children = o["children"];
      if (Array.isArray(children)) walk(children);
    }
  };
  walk(nodes);
  return delta;
}

// True when any `\zaln-s` in the verse carries an x-content that spans a
// CROSS-WORD joiner — maqqef (U+05BE), minus (U+2212), or a hyphen/dash. That
// glues two original-language words into one source token (carrying only the
// first word's, often wrong, strong), which strands the joined word in the
// aligner — the AI-aligner defect seen in Amos UST. The web aligner re-anchors
// it off the UHB on open, but the stored data can't self-heal until it is
// touched/back-filled, so we flag it for a human. Excludes the zero-width
// joiners (U+2060/U+200D) that legitimately sit INSIDE one UHB word.
function contentHasGlueJoiner(s: string): boolean {
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? -1;
    if (cp === 0x05be || cp === 0x002d || (cp >= 0x2010 && cp <= 0x2015) || cp === 0x2212) return true;
  }
  return false;
}
function hasGluedMilestone(nodes: unknown[]): boolean {
  const walk = (list: unknown[]): boolean => {
    for (const node of list) {
      if (!node || typeof node !== "object") continue;
      const o = node as Record<string, unknown>;
      if (
        o["type"] === "milestone" && o["tag"] === "zaln" &&
        typeof o["content"] === "string" && contentHasGlueJoiner(o["content"] as string)
      ) {
        return true;
      }
      const children = o["children"];
      if (Array.isArray(children) && walk(children)) return true;
    }
    return false;
  };
  return walk(nodes);
}

// USFM (ult/ust) integrity lint over the stored verse rows: unbalanced footnotes
// and joiner-glued alignment milestones, per verse. (Verse-coverage / chapter-
// count are guarded by the export shrink guard and validated whole-file
// downstream; not duplicated here.)
export function lintUsfmVerses(verses: VerseRow[]): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const v of verses) {
    if (v.verse === 0) continue;
    let parsed: unknown;
    try {
      parsed = parseVerseContentJson(v);
    } catch {
      continue;
    }
    const vos = (parsed as { verseObjects?: unknown[] })?.verseObjects;
    if (!Array.isArray(vos)) continue;
    const ref = `${v.chapter}:${v.verse}`;
    const delta = footnoteDelta(vos);
    if (delta !== 0) {
      issues.push({
        ...lintCheck("footnote"),
        bucket: "escalate",
        ref,
        ...(delta > 0 ? lintText("footnoteUnclosed", { n: delta }) : lintText("footnoteExtraClose", { n: -delta })),
      });
    }
    if (hasGluedMilestone(vos)) {
      issues.push({
        ...lintCheck("gluedAlignment"),
        bucket: "escalate",
        ref,
        ...lintText("gluedAlignment", {}),
      });
    }
  }
  return issues;
}

// True when a reference parses (used to keep lint robust to odd inputs).
export function refSortable(ref: string): boolean {
  return parseRefOrderKey(ref) !== null;
}
