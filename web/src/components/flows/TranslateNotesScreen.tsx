// TranslateNotesScreen — the translation-notes queue, rebuilt faithfully to the
// approved "Translation Notes — Titus 1" mockup (the design-direction reset).
//
// Translation-primary by construction: the translator is turning an English
// translationNote into their language, so the TARGET DRAFT is the centrepiece
// and everything else on the screen is read-only context for it. There are
// exactly three verbs — Approve / Not needed / Redo — and no authoring chrome:
// no preserve, no hint, no TCM/SH chips, no reorder / insert / retarget, no
// debug row ids, no history dialog. Those belong to the authoring surfaces
// (ReviewQueue, NoteCard), not to a translator's screen.
//
// ── 2026-10-05 quote picker (Benjamin) ──────────────────────────────────────
//
// One exception to "no quote builder": a note can point at the wrong instance
// of a word (LUK 7:32 — the upstream note picked the wrong καί), and the only
// fix used to be leaving for the classic editor. A small edit button on the
// original-language strip opens the classic QuoteBuilderPopper (a dialog below
// md) seeded from the row's quote/occurrence, with the source en_ult as an
// extra lane when the project offers it. The commit is its own outbox patch of
// {quote, occurrence} with its own baseline — never folded into the note-text
// draft — and, like any tN content edit, the server demotes an approved row to
// 'edited', which this screen mirrors.
//
// ── 2026-08-10 responsive layouts (Benjamin) ────────────────────────────────
//
// Below md (900px) nothing changed: one centred column (the mockup's phone
// shell) with the viewport-fixed action bar — that simplicity IS the phone
// design. At md+ the screen becomes master-detail after TranslateWordsScreen's
// precedent (the desk-class primitives in docs/mockups/desktop-first/
// _design.css): a scrollable list pane (340-380px) showing the note queue as
// rows (verse ref · quote-or-note preview · status chip) on the inline-start
// side, and a panel-chromed detail pane holding the same card stack, both
// inside a 1440px centred desk. Selecting a row moves the SAME queue cursor
// the phone's Prev/Next drives — one cursor, two representations — and the
// action bar goes sticky at the pane's bottom instead of viewport-fixed
// (pinned there by margin-block-start:auto when the content is short).
// Logical properties only; the grid column order itself flips under RTL.
//
// ── 2026-08-10 markup round (Benjamin) ──────────────────────────────────────
//
// * List rows preview the TARGET note — the live draft for the open card,
//   else the row's saved target text, else the English source note's first
//   line — NEVER the original-language quote (Hebrew in a one-line preview
//   reads as noise on OT books). Markdown chrome (#, **) is stripped so
//   intro rows stop reading as "# Zechariah 1 General Notes".
// * Prev/Next also live in the topbar as compact icon chevrons (both
//   widths), sharing the card stack's cursor and disabled logic, flipped
//   under RTL per the scripture screen's scaleX pattern.
// * A horizontal touch-swipe on the card stack (phone column and the wide
//   detail pane scroller) pages the same cursor via useSwipeNav — disabled
//   on the done view, direction-mapped to the TARGET language's direction.
//
// ── 2026-08-10 article-type round (Benjamin) ────────────────────────────────
//
// Each note's tA article type ("metaphor", "merism", …) is derived from the
// row's support_reference (last path segment; category prefix stripped for
// the label, full slug kept as the tooltip) and shown as a quiet read-only
// pill on the list rows and in the draft card's header. A compact type
// filter (MUI Select: "All types" plus the types present in THIS chapter's
// queue, with counts) narrows both the list pane and the Prev/Next / swipe /
// advance traversal by mapping cursor movement through a derived index list
// over the frozen queue — the queue itself is never mutated, and with no
// filter active every traversal path is byte-equivalent to before. Filter
// state is component-local and resets on chapter change.
//
// Data + save machinery is the proven plumbing, unchanged:
//   * rows + verses            → useChapter
//   * English source note      → useSourceNotes (published en_tn TSV, keyed by
//                                row id) — the row's OWN `note` is the TARGET
//   * every keystroke          → drafts store (IndexedDB), restored on mount,
//                                cleared by the outbox once the server confirms
//   * saves                    → outbox.enqueueRow with If-Match + baseline
//   * Approve                  → api.validateNote
//   * Not needed               → api.trashNote (the existing tn soft-trash,
//                                relabelled; the row stays recoverable)
//   * Redo                     → api.tnQuick for verse notes; intro/general
//                                notes (verse === 0) use the single-row
//                                translate pipeline instead (classic NoteCard
//                                "Re-run" already does this — issue #300)
//
// Chapter locks (api/src/rows.ts): a tn PATCH is refused (409 chapter_locked)
// for a note an in-flight TRANSLATE run will write — every note of the chapter
// for a chapter-wide run (issue #561, decision B), only the selected notes for
// a single-note redraft. Other runs leave tn PATCH open. Approve (/validate)
// and Not needed (/trash) follow the same rule (issue #602). So while a chapter-wide translate covers this chapter
// the editor is read-only and the banner shows up front (from the pipeline
// store); a single-note or verse-range redraft makes only its own notes
// read-only, also up front (issue #606). A refused save shows the banner on
// that note only.
//
// 409 handling is deliberately minimal: a banner that says another editor
// changed the row, with a reload affordance. The full merge dialog stays on
// the authoring screen.

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FlowHeader, FlowHeaderSlotContext, PHONE_COUNT_SX, PHONE_TITLE_SX } from "./FlowHeader";
import { useFlowAiRun } from "./FlowAiRunAction";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  IconButton,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import useMediaQuery from "@mui/material/useMediaQuery";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CheckIcon from "@mui/icons-material/Check";
import SaveIcon from "@mui/icons-material/Save";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import ViewColumnIcon from "@mui/icons-material/ViewColumn";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";

import { LockBanner } from "./FlowBanners";
import { NotesRapidCheck, type RapidCheckRow } from "./NotesRapidCheck";
import { RapidVerseBlock, type RapidLane, type RapidVerseStop } from "./RapidVerseBlock";
import { FlowStatusChip, type FlowStatusKind } from "./FlowStatusChip";
import { escapeNewlines, isAquiferDraftRow, unescapeNewlines, waitForOp } from "./translateShared";
import { useSwipeNav } from "./useSwipeNav";
import { QuoteBuilderPopper, type QuoteBuilderExtraLane } from "../QuoteBuilderPopper";
import { collectStrongs } from "../HebrewLine";
import { isolate } from "../DraftMissingTemplatesButton";
import { UltAlignmentStrip } from "./UltAlignmentStrip";
import { buildAlignmentStrip } from "./alignmentStripModel";
import type { FlowScreenContext } from "./types";

// The aligner, opened in place from the quote picker (#942). Lazy: most
// sessions never open it, and it pulls in the drag and tap aligners.
const TranslateAlignScreen = lazy(() => import("./TranslateAlignScreen"));

import { useBook } from "../../hooks/useBook";
import { useChapter } from "../../hooks/useChapter";
import { useProjectConfig, isTranslationProject } from "../../hooks/useProjectConfig";
import { useSourceNotes } from "../../hooks/useSourceNotes";
import { useSourcePlan } from "../../hooks/sourcePlans";
import { chapterHasSource } from "../../lib/sourceNotePlan";
import { useSourceScripture } from "../../hooks/useSourceScripture";
import { useLexicon } from "../../hooks/useLexicon";
import { buildQuoteFromSelection, quotePickUnchanged, selectionFromQuote } from "../../lib/quoteBuilder";
import type { HighlightKey } from "../../lib/highlight";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard";
import {
  useNotesRapidCheck,
  useRapidHiddenColumns,
  useRapidHiddenLanes,
  useRapidVersePlacement,
  useShowSourceUlt,
  useShowSourceUltAlignment,
} from "../../lib/editorPrefs";
import { isApprovableRow } from "../../lib/reviewApproval";
import { resolveSourceRef } from "../../lib/sourceRef";
import {
  buildVerseIndex,
  clampCoveredForRender,
  coveredLaneSlices,
  noteCoveredVerses,
  noteRefLabel,
  verseObjectsOf,
} from "../../lib/verseRange";
import { buildTnQuickRequest } from "../../lib/tnQuickRequest";
import {
  introRedoTimeoutMs,
  redoErrorIsAiUnconfigured,
  tnRedoBlockedReason,
  tnRedoUsesPipeline,
} from "../../lib/tnRedo";
import {
  isAiNeedsOrgKey,
  isAiProviderNotConfigured,
  QUICK_DRAFTS_NEED_ORG_KEY,
} from "../../lib/aiProviderErrors";
import { resolveFlowChipStatus, flowChipKind, type FlowChipStatus } from "../../lib/flowStatusChip";
import {
  RAPID_STATUS_BUCKETS,
  rapidStatusBucket,
  rapidStatusOffered,
  rapidStatusMatches,
  withOpenNote,
  type RapidStatusBucket,
} from "../../lib/rapidStatusFilter";
import { RapidStatusFilterMenu, RapidStatusFilterLine } from "./RapidStatusFilter";
import { flowLaneSegmentsAcross, type FlowQuote, type FlowSegment } from "../../lib/flowHighlight";
import { RapidVerseLanes, type RapidLaneSpec } from "./RapidVerseLanes";
import { RapidVersePlacementToggle } from "./RapidVersePlacementToggle";
import { isHebrewBook } from "../../lib/sourceSearch";
import { realChapters } from "../../lib/bookSummary";
import { drafts, rowKey } from "../../sync/drafts";
import { useShowDraftEditors } from "../../sync/draftEditors";
import {
  isEditorsPendingSave,
  pendingRevertSave,
  revertMarks,
  rowSaveEnded,
  withPendingReverts,
  type PendingRowSave,
} from "../../sync/draftSaveState";
import { onOpDropped, onOutboxResult, outbox, type DroppedOp, type OutboxOp } from "../../sync/outbox";
import { pipelineStore, getSessionKey, type PipelineJob } from "../../sync/pipelineStore";
import { jobLocksChapterNotes, jobLocksNote, lockJobReleased } from "../../lib/chapterLock";
import { redoOutcome } from "../../lib/applySkipped";
import { useRapidBulk } from "./useRapidBulk";
import { editsWithVersions, statusesAfterAssistantSave, statusesAfterRefusal } from "./rapidAssistant";
import {
  api,
  ApiError,
  isChapterLockedBody,
  type ChapterLockedBody,
  type TnRow,
  type TqRow,
} from "../../sync/api";
import { versionMismatchRow } from "../../lib/versionMismatch";
import { SCRIPTURE_FONT_STACK } from "../../theme";
import { arabicFontSize, editsArabicScript, startsArabicScript } from "../../lib/arabicScriptSize";

export interface TranslateNotesScreenProps extends FlowScreenContext {
  book: string;
  chapter: number;
  // Optional deep-link verse (e.g. from the Books "Continue" card, a manual
  // URL edit, or browser Back/Forward). Seeds the queue cursor to the first
  // queue entry at or after this verse on mount/chapter change, and re-seeks
  // it again on any later change to this prop within the same chapter (see
  // the dedicated seek effect below) — without rebuilding the queue itself.
  verse?: number;
  // Optional deep-link note id (#/notes/{book}/{ch}/{vs}?row={id}) — the
  // SyncStatusBar "N unsaved" jump menu sends it so the cursor lands on the
  // exact note holding the draft, not just the verse's first card. When the id
  // isn't in the queue (trashed, or a stale link) the verse seek still applies.
  rowId?: string;
}

// A card is terminal in exactly two ways — the two verbs that finish it.
// "Edited" is a chip, not a terminal state: editing a draft does not approve it,
// and pretending otherwise would report progress the server does not have.
type CardStatus = "approved" | "skipped";

// Content width. The mockup is a 430px phone shell; 480 keeps the same one-column
// reading measure while giving desktop a little more room for long notes.
const COLUMN_PX = 480;

// tA article type, derived from the row's support reference:
// "rc://*/ta/man/translate/figs-metaphor" → slug "figs-metaphor". The display
// label strips the category prefix and reads hyphens as spaces —
// "figs-metaphor" → "metaphor", "writing-newevent" → "newevent",
// "grammar-connect-logic-result" → "connect logic result". The full slug
// stays available as the tooltip (2026-08-10 article-type round).
function typeSlugOf(supportReference: string | null | undefined): string | null {
  if (!supportReference) return null;
  const seg = supportReference.split("/").filter(Boolean).pop();
  return seg || null;
}

function typeLabelOf(slug: string): string {
  return slug.replace(/^(?:figs|translate|writing|grammar)-/, "").replace(/-/g, " ");
}

interface LaneProps {
  label: string;
  // Gates the "no text" empty state only — the rendered body comes from
  // `segments` (which already carries this text, marked up per token).
  text: string | null;
  segments: FlowSegment[];
  labelFontFamily: string | undefined;
  mark: (segments: FlowSegment[]) => ReactNode;
}

// Read-only scripture reference lane (ULT/UST) above a note card, with the
// note's quote highlighted via `mark`.
//
// Hoisted to module scope (2026-08-16, nested-component audit, issue #172):
// declaring this inside TranslateNotesScreen's body gave it a new function
// identity on every parent render, so React remounted the whole subtree on
// every hub/screen re-render rather than just when its own props changed.
// `theme.typography.fontFamily` and the `mark` highlighter are now explicit
// props instead of closed-over values, following the QaPair hoist pattern in
// TranslateQuestionsScreen.tsx.
function Lane({ label, text, segments, labelFontFamily, mark }: LaneProps) {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        bgcolor: "action.hover",
        borderRadius: "9px",
        paddingBlock: 1.25,
        paddingInline: 1.5,
        fontFamily: SCRIPTURE_FONT_STACK,
        fontSize: "1.03rem",
        lineHeight: 1.55,
        "& + &": { mt: 1 },
      }}
    >
      <Box
        component="span"
        sx={{
          display: "block",
          fontFamily: labelFontFamily,
          fontSize: "0.656rem",
          fontWeight: 700,
          letterSpacing: "0.08em",
          color: "text.secondary",
          mb: 0.375,
        }}
      >
        {label}
      </Box>
      {text ? (
        // dir="auto" follows the *content*: Arabic lane text lays out RTL with
        // trailing punctuation on the correct side, English stays LTR. The
        // label above keeps the container's direction. Arabic is drawn a size
        // larger to match the English (arabicScriptSize).
        <Box
          component="span"
          dir="auto"
          sx={{ display: "block", textAlign: "start", fontSize: arabicFontSize("1em", startsArabicScript(text)) }}
        >
          {mark(segments)}
        </Box>
      ) : (
        <Box component="em" sx={{ color: "text.secondary", fontSize: "0.875rem" }}>
          {t("flowTranslate.laneNoText", { label })}
        </Box>
      )}
    </Box>
  );
}

// A stable empty list, so a verse group with no quotes keeps its memo.
const NO_QUOTES: readonly FlowQuote[] = [];
const NO_HIDDEN_STATUSES: ReadonlySet<RapidStatusBucket> = new Set();

export default function TranslateNotesScreen({ book, chapter, verse, rowId, role, me, onNavigate }: TranslateNotesScreenProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  // --hl from docs/flows/ui/_tokens.css: the quote highlight in scripture, and
  // the ground the "Edited" chip and the tap-to-edit hover share.
  const HL = dark ? "rgba(49, 173, 227, 0.26)" : "rgba(49, 173, 227, 0.18)";
  const INSPIRE = "#31ADE3";
  const INSPIRE_DEEP = "#1B84B8";
  const ACCENT = dark ? INSPIRE : INSPIRE_DEEP;
  // .ref in the mockup: Ocean in light, Cultivate in dark.
  const REF_COLOR = dark ? "#70C9CC" : "#014263";
  const { ok, skip } = theme.palette.flows;
  // md+ (>=900px, the words screen's breakpoint): master-detail side by side
  // instead of the phone's single centred column (2026-08-10, header).
  const wide = useMediaQuery(theme.breakpoints.up("md"));
  // Phone (<560): the title row shares one bar with the account controls
  // (#299), so it shows the passage reference instead of the long title and
  // drops secondary icons (#517).
  const isTabletUp = useMediaQuery(theme.breakpoints.up("tablet"));
  // Directional chevrons follow the UI direction (TranslateScriptureScreen's
  // pattern) — MUI does not flip icons under RTL by itself.
  const chevronFlip = theme.direction === "rtl" ? { transform: "scaleX(-1)" } : undefined;

  const projectConfig = useProjectConfig();
  const translationMode = isTranslationProject(projectConfig);
  const targetLabel = projectConfig?.languageName || t("flowTranslate.targetFallback");
  const litLabel = projectConfig?.litLabel || "ULT";
  const simLabel = projectConfig?.simLabel || "UST";

  // The English source note lives in the PUBLISHED source repo, not in D1: in a
  // translation-mode workspace the row's own `note` IS the target being drafted
  // (useSourceNotes.ts:4-7 says this for the tQ twin, and ResourceColumn.tsx:326-338
  // wires the tN case exactly this way). Null projection = no project-wide tN
  // source; with no English note the card degrades to a plain statement rather
  // than showing the target text twice, worded per chapter (sourcePlan below).
  const sourceProjection = useMemo(
    () => resolveSourceRef(projectConfig?.translationSource, "tn"),
    [projectConfig],
  );
  const sourceNotes = useSourceNotes(translationMode ? book : null, sourceProjection);
  // Which chapters have a source at all: a Door43 override can give a chapter
  // one when the project has no project-wide tN repo (#697).
  const sourcePlan = useSourcePlan(translationMode ? book : null, "tn", sourceProjection);

  // The published source-language literal bible (translationSource `lit`, e.g.
  // unfoldingWord/en_ult) as an optional third read-only lane (issue #430). A
  // BSOJ translator's lit/sim lanes are AVD/NAV; the English the notes were
  // written against is nowhere on this screen otherwise. Offered only when the
  // project's own lit lane isn't already that repo (an English-root workspace
  // would show ULT twice), and only fetched while the toggle is on.
  const sourceLitRef = useMemo(
    () => resolveSourceRef(projectConfig?.translationSource, "lit"),
    [projectConfig],
  );
  const sourceUltAvailable =
    translationMode &&
    sourceLitRef != null &&
    !(sourceLitRef.org === projectConfig?.org && sourceLitRef.repo === projectConfig?.repos?.lit);
  // "en_ult" → "ULT": the resource code after the language prefix, the same
  // convention orgInference derives lane labels from.
  const sourceUltLabel = useMemo(() => {
    const code = sourceLitRef?.repo.split("_").slice(1).join("_").toUpperCase();
    return code || "ULT";
  }, [sourceLitRef]);
  const [showSourceUlt, setShowSourceUlt] = useShowSourceUlt();
  const sourceUltOn = sourceUltAvailable && showSourceUlt;
  // Quote picker (2026-10-05 header): open state lives up here because the
  // picker also wants the source en_ult lane, fetched while it is open even
  // when the lane toggle is off.
  // Keyed by the row it was opened for, so a different card never inherits
  // an open picker (derived here, not reset in an effect).
  const [quoteOpenRowId, setQuoteOpenRowId] = useState<string | null>(null);
  const [quoteKeys, setQuoteKeys] = useState<Set<HighlightKey>>(() => new Set());
  // State, not a ref: the popper reads its anchor during render.
  const [quoteAnchor, setQuoteAnchor] = useState<HTMLButtonElement | null>(null);
  const sourceUlt = useSourceScripture(
    sourceUltOn || (sourceUltAvailable && quoteOpenRowId != null) ? book : null,
    chapter,
    sourceLitRef,
    "SOURCE_LIT",
  );
  // Second toggle (#431): draw that lane as a read-only alignment strip. Only
  // offered, and only effective, while the lane itself is on.
  const [showUltAlignment, setShowUltAlignment] = useShowSourceUltAlignment();
  const ultAlignmentOn = sourceUltOn && showUltAlignment;

  const { status, data, refetch, applyLocalRowPatch, applyLocalRowReplacement } = useChapter(
    book,
    chapter,
  );
  // Chapter count for "Continue to chapter N+1" — summary only; the per-chapter
  // payloads stay lazy.
  const { summary } = useBook(book, true);
  const chapterCount = summary ? realChapters(summary).length : null;

  // ── queue ────────────────────────────────────────────────────────────────
  // Frozen once per chapter so the denominator ("3 of 8") and the progress bar
  // stay stable: approving a card, or moving one to the trash, must not
  // renumber the queue under the translator's hands.
  const chapterKey = `${book}:${chapter}`;
  const [queue, setQueue] = useState<{ key: string; ids: string[] } | null>(null);
  const [statuses, setStatuses] = useState<Record<string, CardStatus>>({});
  const [editedIds, setEditedIds] = useState<Set<string>>(() => new Set());
  const [cursor, setCursor] = useState(0);
  const [view, setView] = useState<"cards" | "done">("cards");
  const [reviewing, setReviewing] = useState(false);
  // Article-type filter (slug, e.g. "figs-metaphor"); null = show everything.
  // Session-local, reset on chapter change (2026-08-10 article-type round).
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.book !== book || data.chapter !== chapter) return;
    if (queue?.key === chapterKey) return;
    const ordered = [...data.tn]
      .filter((r) => r.trashed_at == null)
      .sort((a, b) => a.verse - b.verse || (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const seed: Record<string, CardStatus> = {};
    for (const r of ordered) if (r.translation_state === "validated") seed[r.id] = "approved";
    const firstOpen = ordered.findIndex((r) => !seed[r.id]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- builds and seeds the frozen per-chapter queue (cursor, statuses, view, type filter) once the chapter payload lands; queue progression is kept on its proven post-commit timing, as in TranslateScriptureScreen.
    setQueue({ key: chapterKey, ids: ordered.map((r) => r.id) });
    setStatuses(seed);
    setEditedIds(new Set());
    const rowIdx = rowId != null ? ordered.findIndex((r) => r.id === rowId) : -1;
    if (rowIdx >= 0) {
      // An exact note id wins over the verse seek — several notes can share a
      // verse, and the id names the one the deep link (e.g. the "N unsaved"
      // jump menu) actually meant.
      setCursor(rowIdx);
    } else if (verse != null) {
      // A verse past the last note's verse has no >= match (-1); clamp to the
      // last card instead of falling back to index 0, which would jump to the
      // top of the chapter instead of near where the user asked to look.
      const seekIdx = ordered.findIndex((r) => r.verse >= verse);
      setCursor(seekIdx < 0 ? (ordered.length > 0 ? ordered.length - 1 : 0) : seekIdx);
    } else {
      setCursor(firstOpen < 0 ? 0 : firstOpen);
    }
    // A deep-linked verse or note always lands on the card view, even if every
    // note in the chapter is already approved — "done" would otherwise discard
    // the requested target.
    setView(verse != null || rowIdx >= 0 ? "cards" : ordered.length > 0 && firstOpen < 0 ? "done" : "cards");
    setReviewing(false);
    setTypeFilter(null);
    // `verse` and `rowId` deliberately not deps beyond this — this effect only builds the
    // queue and seeds its cursor once per mount/chapter change (the
    // `queue?.key === chapterKey` guard above). Re-seeking on a later,
    // same-chapter change to `verse` is handled by the dedicated effect below,
    // which does not rebuild the queue or reset statuses/editedIds/typeFilter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, book, chapter, queue, chapterKey]);

  const rowById = useMemo(() => {
    const m = new Map<string, TnRow>();
    for (const r of data?.tn ?? []) m.set(r.id, r);
    return m;
  }, [data]);

  // Note rows in THIS book holding persisted unsaved typing (IndexedDB drafts
  // from this browser). Drives the list pane's "Unsaved" chip so a translator
  // following the top bar's "N unsaved" jump can see exactly which note it
  // meant — the open card's own live diff is covered separately by hasDiff.
  const [draftRowIds, setDraftRowIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    // `active` fences the subscription's initial async snapshot: subscribe()
    // fires the callback from a listAll() promise that unsubscribe does NOT
    // cancel, so on a book change the outgoing effect's late snapshot could
    // otherwise land after the new book's and mark colliding row ids (ids are
    // only unique per book) Unsaved.
    let active = true;
    const unsub = drafts.subscribe((list) => {
      if (!active) return;
      const ids = new Set<string>();
      for (const d of list) {
        if (d.quarantined) continue;
        if (d.meta.kind === "row" && d.meta.rowKind === "tn" && d.meta.book === book) {
          ids.add(d.meta.id);
        }
      }
      setDraftRowIds(ids);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [book]);

  const queueIds = queue?.key === chapterKey ? queue.ids : null;
  const total = queueIds?.length ?? 0;
  const currentId = queueIds && cursor < queueIds.length ? queueIds[cursor] : null;
  const row = currentId ? (rowById.get(currentId) ?? null) : null;
  // The selected note's editor is on screen; a draft on any other note (e.g.
  // after Next) gets the unsaved-drafts reminder (#372).
  useShowDraftEditors(row ? [rowKey("tn", book, row.id)] : []);
  const statusedCount = queueIds ? queueIds.filter((id) => statuses[id]).length : 0;

  // Re-seek the cursor when `verse` changes while the queue is already built
  // for the current chapter — e.g. editing the URL from #/notes/RUT/1 to
  // #/notes/RUT/1/9, or Back/Forward between two verses of the same chapter
  // (issue #201). Cross-chapter deep links are handled above, by the queue
  // rebuild itself. Guarded on an actual change of `verse` (compared with the
  // previous value, not just any re-render) so this never fires on plain cursor
  // navigation (Prev/Next), a status change, or unrelated re-renders — only a
  // real prop change moves the cursor here. Uses the same setCursor/setView
  // pair the list pane's row click uses, so drafts stash/hydrate exactly as
  // they do for a manual row click — no queue rebuild, no reset of statuses/
  // editedIds. Adjusted during render (React's "adjust state when a prop
  // changes" pattern, as in TranslateScriptureScreen) with the previous
  // verse/rowId held in state; the commit this skips only re-showed the card
  // that was already open, so no row is hydrated or stashed differently.
  const [prevVerse, setPrevVerse] = useState(verse);
  const [prevRowId, setPrevRowId] = useState(rowId);
  if (prevVerse !== verse || prevRowId !== rowId) {
    setPrevVerse(verse);
    setPrevRowId(rowId);
    if (queueIds && queueIds.length > 0) {
      // Honoring a same-chapter verse change always overrides an active type
      // filter (issue #226, gap 2). The requested verse's note may be a
      // different type — hidden by the filter — and the filter effect below
      // would otherwise immediately yank the cursor to the first visible row,
      // so the URL never lands on the requested verse. Clearing the filter
      // first (batched with the setCursor) lets that effect early-return
      // instead of fighting this one, and mirrors what the queue-build path
      // does on a cross-chapter deep link.
      setTypeFilter(null);
      // Same precedence as the queue-build seek: an exact note id (from the
      // "N unsaved" jump menu) beats the verse's first-card heuristic.
      const rowIdx = rowId != null ? queueIds.indexOf(rowId) : -1;
      if (rowIdx >= 0) {
        setCursor(rowIdx);
        setView("cards");
      } else if (verse == null) {
        // The verse segment was dropped (e.g. #/notes/RUT/1/9 → #/notes/RUT/1
        // via Back/Forward or a manual URL edit). Restore the same no-verse
        // init the mount/queue-build path uses: first still-open card, or the
        // done view when every card in the chapter is already statused (issue
        // #226, gap 1).
        const firstOpen = queueIds.findIndex((id) => !statuses[id]);
        setCursor(firstOpen < 0 ? 0 : firstOpen);
        setView(firstOpen < 0 ? "done" : "cards");
      } else {
        const seekIdx = queueIds.findIndex((id) => (rowById.get(id)?.verse ?? -Infinity) >= verse);
        setCursor(seekIdx < 0 ? queueIds.length - 1 : seekIdx);
        setView("cards");
      }
    }
  }

  // ── article-type filter (2026-08-10) ─────────────────────────────────────
  // Distinct types present in THIS chapter's queue, with counts — the filter
  // menu is built from what is actually here, never a global taxonomy.
  const typeOptions = useMemo(() => {
    if (!queueIds) return [];
    const counts = new Map<string, { label: string; count: number }>();
    for (const id of queueIds) {
      const slug = typeSlugOf(rowById.get(id)?.support_reference);
      if (!slug) continue;
      const entry = counts.get(slug);
      if (entry) entry.count += 1;
      else counts.set(slug, { label: typeLabelOf(slug), count: 1 });
    }
    return [...counts.entries()]
      .map(([slug, v]) => ({ slug, label: v.label, count: v.count }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [queueIds, rowById]);

  // The type filter's matches: an ascending index list over the FROZEN queue —
  // the queue itself is never mutated. Rapid check's status filter narrows
  // this further into `visibleIdx` (below, after `rapid`).
  const typeMatchIdx = useMemo(() => {
    if (!queueIds || !typeFilter) return [];
    const out: number[] = [];
    queueIds.forEach((id, i) => {
      if (typeSlugOf(rowById.get(id)?.support_reference) === typeFilter) out.push(i);
    });
    return out;
  }, [queueIds, typeFilter, rowById]);

  // Applying a filter the current card doesn't match snaps the cursor to the
  // first matching card (an empty match set renders the empty state instead).
  // A filter whose type vanished from the queue (refetch) clears itself.
  useEffect(() => {
    if (!typeFilter || !queueIds) return;
    if (!typeOptions.some((o) => o.slug === typeFilter)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- kept after commit on purpose: "Review again" and the row-gone Next button can move the cursor to a card the filter hides, and that card is committed (and its draft hydrated) before this snap; moving the snap into render would skip that row's hydration and change the drafts sequence.
      setTypeFilter(null);
      return;
    }
    if (typeMatchIdx.length === 0) return;
    if (!typeMatchIdx.includes(cursor)) setCursor(typeMatchIdx[0]);
  }, [typeFilter, typeOptions, typeMatchIdx, cursor, queueIds]);

  // ── editor state ─────────────────────────────────────────────────────────
  const [draftValue, setDraftValue] = useState("");
  // The saved text the editor diffs against. `baseline` (state) is what render
  // reads for hasDiff; `baselineRef` is the same value for handlers and
  // effects, several of which read it after an await. Always write both
  // through setBaseline so they never disagree (the ReviewQueue pattern, #636).
  const [baseline, setBaselineState] = useState("");
  const baselineRef = useRef("");
  const setBaseline = useCallback((next: string) => {
    baselineRef.current = next;
    setBaselineState(next);
  }, []);
  // The note of this screen's save for row `id` while it can still land. Until
  // then a note typed back to the baseline but differing from what was sent
  // stays a draft (withPendingReverts, #632 item 2). Cleared by that save's
  // outcome (the listener below the persist effect), never by a version check:
  // the row can reach a new version before the save lands (review A2).
  const sentRef = useRef<(PendingRowSave & { id: string }) | null>(null);
  // Ops this screen heard end since it mounted, so a draft lookup's outbox
  // read cannot restore a save that ended while the read was in flight (#658).
  const endedOpsRef = useRef(new Set<string>());
  // Re-runs the persist effect when the protection ends.
  const [sentTick, setSentTick] = useState(0);
  // "Hydration for this key has started" — set synchronously, guards against
  // re-entering the hydrate branch and against a stale async lookup landing
  // after a newer row change.
  const hydratedKeyRef = useRef<string | null>(null);
  // "Hydration for this key has FULLY settled" (sync setup *and* the async
  // drafts.get() lookup resolved) — deliberately React state, not a ref. See
  // issue #167 and the comment on the hydrate/stash effects below.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [editing, setEditing] = useState(false);
  // Phone focus mode (2026-08-15, mobile polish): with the on-screen keyboard
  // up there is almost no room, so an active edit on a narrow viewport hides
  // the surrounding chrome (topbar, action bar, Prev/Next, type filter) and
  // leaves only the scripture/source context cards, the editor, and its Done
  // button. Wide/desktop behavior is untouched — this is always false there.
  const focusMode = !wide && editing;
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const editorInputRef = useRef<HTMLTextAreaElement>(null);

  const [busy, setBusy] = useState(false);
  const [redoing, setRedoing] = useState(false);
  // Intro Redo is async (pipeline). Track the exact job + row we started so
  // onComplete / timeout only settle *this* Redo — not chapter-wide translate
  // jobs or a Redo on another note/screen (issue #300 review).
  const pendingIntroRedoRef = useRef<{ jobId: string; rowId: string } | null>(null);
  // Same pending row id as state, because the inline editor has to LOCK while a
  // background redraft is in flight: the draft key is per row, and settling a
  // done job clears that draft — so anything typed in the meantime would be
  // silently discarded (codex P1 on #300). A ref can't gate a render.
  const [introRedoRowId, setIntroRedoRowId] = useState<string | null>(null);
  // Every setRedoing call writes this ref on the line before, so handlers that
  // read it after an await see the latest value without a render-time copy.
  const redoingRef = useRef(false);
  const introRedoTimerRef = useRef<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; severity: "info" | "warning" } | null>(null);
  // The row a settled 409 belongs to — not a bare flag. The outbox listener
  // hears every conflict in this book, including leftover ops from earlier
  // sessions or another tab; a flag painted "another editor changed THIS
  // note" on whatever card happened to be open (2026-10-03 report). Keyed by
  // id, the banner shows only on its own card; conflicts on other rows stay
  // in SyncStatusBar's conflict panel, which lists every conflicted op.
  const [conflictRowId, setConflictRowId] = useState<string | null>(null);
  // A save/approve/set-aside the server refused with 409 chapter_locked, and
  // the note it was for. The refusal is about that note — a single-note
  // redraft locks only its own notes — so the banner shows on that note only
  // (issue #606).
  const [chapterLock, setChapterLock] = useState<{ body: ChapterLockedBody; rowId: string } | null>(null);
  // A chapter-wide translate run rewrites every note here when it applies, so
  // the server refuses note edits until it finishes (issue #561). Read it from
  // the pipeline store so the banner and the read-only editor show before
  // anyone types, not only after a save is refused. A single-note or
  // verse-range redraft locks only the notes it covers (issue #606).
  const [pipelineJobs, setPipelineJobs] = useState<PipelineJob[]>([]);
  useEffect(
    () =>
      pipelineStore.subscribe((list) => {
        setPipelineJobs(list);
        // Drop a refused-save banner once the run it named has finished, so
        // going back to that note doesn't show a stale lock (issue #606).
        setChapterLock((prev) => (prev && lockJobReleased(prev.body.jobId, list) ? null : prev));
      }),
    [],
  );
  const translateLockJob = useMemo(
    () => pipelineJobs.find((j) => jobLocksChapterNotes(j, book, chapter)) ?? null,
    [pipelineJobs, book, chapter],
  );
  const rowTranslateLocked = useMemo(
    () => row != null && pipelineJobs.some((j) => jobLocksNote(j, book, row)),
    [pipelineJobs, book, row],
  );
  // Sticky once the server tells us the AI proxy isn't configured — there is no
  // capability flag to read up front, so the first 503 is how we learn.
  const [aiUnavailable, setAiUnavailable] = useState<string | null>(null);

  const say = useCallback((text: string, severity: "info" | "warning" = "warning") => {
    setNotice({ text, severity });
  }, []);

  // Hydrate the editor on card change: a persisted draft (unsaved typing from
  // this browser) wins over the row's own content.
  //
  // Third issue-#167 fix, this one for React StrictMode (web/src/main.tsx —
  // enabled): on a component's first mount, StrictMode runs this effect,
  // immediately runs its cleanup (cancelled = true), then re-runs the effect
  // body — simulating a fast unmount/remount, dev-only. The re-run used to
  // bail out at `if (hydratedKeyRef.current === nonceKey) return;` alone
  // (already true, set synchronously by the first run) and do nothing else;
  // meanwhile the first run's own drafts.get() eventually resolves but bails
  // at its `cancelled` check, so setSettledKey never fires for that row —
  // the initially-mounted card could never persist a draft, since the stash
  // effect's settledKey guard stayed permanently unmet for it.
  //
  // Fix: only skip entirely once BOTH hydratedKeyRef and settledKey already
  // match this nonceKey. When hydratedKeyRef matches but settledKey doesn't
  // (StrictMode's second invocation, or any other race that left a lookup
  // stranded), skip re-running the *synchronous* setup — draftValue/baseline
  // are already right, no need to reset them — but still start a *fresh*,
  // independently-cancellable lookup. Only one of the two invocations' async
  // callbacks can ever be live (the other's cleanup already flipped its own
  // `cancelled`), so exactly one settles the key; a data-application race
  // between overlapping lookups still can't happen, since that's guarded
  // by each callback's own `cancelled` closure exactly as before.
  useEffect(() => {
    if (!row) return;
    const key = rowKey("tn", book, row.id);
    const nonceKey = `${key}#${reloadNonce}`;
    if (hydratedKeyRef.current === nonceKey && settledKey === nonceKey) return;
    if (hydratedKeyRef.current !== nonceKey) {
      hydratedKeyRef.current = nonceKey;
      const fallback = unescapeNewlines(row.note);
      setBaseline(fallback);
      setDraftValue(fallback);
      setEditing(false);
    }
    let cancelled = false;
    // The outbox is read alongside the draft (#658): returning to this screen
    // while its save is pending starts with no sentRef, so a note typed back
    // to its baseline would be cleared from the drafts store.
    void Promise.all([drafts.get(key), outbox.listWithUncommitted().catch(() => [] as OutboxOp[])]).then(([rec, ops]) => {
      if (cancelled || hydratedKeyRef.current !== nonceKey) return;
      if (sentRef.current?.id !== row.id) {
        const pending = pendingRevertSave(rec, ops, { rowKind: "tn", id: row.id, book }, endedOpsRef.current);
        // Only the field this screen edits; a mark NoteCard left for the quote
        // is not this screen's to keep.
        if (pending && typeof pending.patch.note === "string") {
          sentRef.current = {
            id: row.id,
            patch: { note: pending.patch.note },
            shown: { note: pending.shown.note },
            opId: pending.opId,
          };
        }
      }
      const payload = rec?.payload as
        | { patch?: Record<string, unknown>; baseline?: Record<string, unknown> }
        | undefined;
      const patchVal = payload?.patch?.note;
      if (typeof patchVal === "string") setDraftValue(unescapeNewlines(patchVal));
      const baselineVal = payload?.baseline?.note;
      if (typeof baselineVal === "string") setBaseline(unescapeNewlines(baselineVal));
      // Mark this key fully settled — sync setup AND the async lookup have
      // both landed — whether or not a persisted draft was found. This is
      // STATE, not a ref: setting it is guaranteed to produce a render/effect
      // pass, so the stash effect below is never left waiting on a pass that
      // depends on some *other* setState call happening to fire too. See
      // issue #167 (three separate bugs fixed by this split and the guard
      // above, all documented here and on the stash effect).
      setSettledKey(nonceKey);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.id, book, reloadNonce, settledKey]);

  const hasDiff = draftValue !== baseline;

  // While THIS row has a background redraft in flight the inline editor is
  // read-only: settling a done job clears the row's draft and refetches, so
  // anything typed in that window would be thrown away. Only the pending row
  // locks — a redraft on one note must not block editing another. A
  // chapter-wide translate run locks every note (issue #561); typing already in
  // the draft store stays there.
  const editLocked =
    translateLockJob != null || rowTranslateLocked || (introRedoRowId != null && row?.id === introRedoRowId);

  // Stash every keystroke. Nothing leaves the browser here — the draft store
  // is what makes "no save on blur, no save on unmount" safe.
  //
  // Guarded on settledKey, not merely on "hydration started" (issue #167,
  // two related bugs found in review):
  //
  // 1. A guard based on a REF that lags one commit behind row?.id (the
  //    original attempt) assumed the hydration effect's setDraftValue always
  //    produces a follow-up render for the lagging ref to catch up on. React
  //    skips that render when the new row's raw content happens to be
  //    Object.is-equal to the outgoing row's leftover text, silently
  //    breaking the guard for that row.
  // 2. A guard based on hydratedKeyRef ALONE (set synchronously the instant
  //    hydration *starts*, the second attempt) is worse: it treats the
  //    hydrate effect's own synchronous setDraftValue(fallback) commit as
  //    "already hydrated," so this effect can run — and call drafts.clear()
  //    — before the async drafts.get() lookup has resolved. Concretely: row
  //    change to B (which has a persisted draft) → hydrate branch sets
  //    baseline=fallback, calls setDraftValue(fallback) (a REAL render,
  //    since B's fallback differs from the outgoing row's text) → THIS
  //    effect re-runs in the very next commit, sees draftValue === baseline
  //    (both "fallback," since the async lookup hasn't overwritten it yet)
  //    → clears the persisted draft in IndexedDB before it was ever read.
  //
  // settledKey is set only from inside the async lookup's .then(), so it
  // can't go true until the read has actually completed — independent of
  // whichever setState calls happen to fire along the way, in either
  // effect.
  useEffect(() => {
    if (!row) return;
    const key = rowKey("tn", book, row.id);
    const nonceKey = `${key}#${reloadNonce}`;
    if (settledKey !== nonceKey) return;
    const sent = sentRef.current && sentRef.current.id === row.id ? sentRef.current : undefined;
    const diff = draftValue !== baselineRef.current ? { note: draftValue } : {};
    const patch = withPendingReverts(diff, { note: draftValue }, sent?.patch);
    // Record a kept type-back so a remount can restore the protection (#658).
    const reverted = revertMarks(diff, patch, sent);
    if ("note" in patch) {
      void drafts.set(
        key,
        { patch: { note: draftValue }, baseline: { note: baselineRef.current }, ...(reverted ? { reverted } : {}) },
        row.version,
        { kind: "row", rowKind: "tn", id: row.id, book, chapter: row.chapter, verse: row.verse },
      );
    } else {
      void drafts.clear(key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftValue, row?.id, row?.version, book, reloadNonce, settledKey, sentTick]);

  // End the type-back protection when this screen's pending save can no
  // longer land: confirmed, refused, dropped as "locked", or discarded. A 409
  // that waits for keep-mine, or a save still queued after waitForOp gave up,
  // keeps it. On a 200 the baseline takes the sent values in the same tick
  // (also after a keep-mine, where saveDraft no longer moves it), and the
  // persist effect re-runs against it, so a kept revert stays a draft.
  useEffect(() => {
    const end = (op: DroppedOp, ok: boolean) => {
      endedOpsRef.current.add(op.id);
      const sent = sentRef.current;
      if (!sent || !isEditorsPendingSave(sent, op, { rowKind: "tn", id: sent.id, book })) return;
      sentRef.current = null;
      if (ok && hydratedKeyRef.current?.startsWith(`${rowKey("tn", book, sent.id)}#`)) {
        // The display form of what was sent: this screen's own text as typed,
        // or, for a save recovered from the outbox (#658), the form its mark
        // recorded (NoteCard sends TSV newlines).
        const shown = sent.shown.note;
        if (typeof shown === "string") setBaseline(shown);
      }
      setSentTick((n) => n + 1);
    };
    const offResult = onOutboxResult((op, result) => {
      if (rowSaveEnded(result)) end(op, result.kind === "ok");
    });
    // A discard in this tab or another (#637 review item 1).
    const offDrop = onOpDropped((op) => end(op, false));
    return () => {
      offResult();
      offDrop();
      // A save from the previous book can no longer be heard here, so its
      // protection must not outlive the listener.
      sentRef.current = null;
    };
  }, [book, setBaseline]);

  useUnsavedGuard(hasDiff);

  // ── rapid check layout (laptop and up) ───────────────────────────────────
  // A dense, keyboard-driven rendering of the SAME queue, cursor and editor
  // (NotesRapidCheck.tsx). Offered only from lg (1200px): its five columns
  // were designed at 1366 and crowd below that. Smaller screens always get
  // the card view, and the toggle is hidden there.
  const rapidRoom = useMediaQuery(theme.breakpoints.up("lg"));
  const [rapidPref, setRapidPref] = useNotesRapidCheck();
  const rapid = rapidPref && rapidRoom;
  // Columns and lanes the translator hid, remembered per browser (#830 and
  // the declutter round): see RapidColumnHeader and RapidVerseBlock.
  const [rapidHiddenCols, setRapidHiddenCol] = useRapidHiddenColumns();
  const [rapidHiddenLanes, setRapidHiddenLane] = useRapidHiddenLanes();
  // Where the verse text shows (be:rapidVersePlacement): pinned at the top
  // (default) or inline above each verse group's notes. Never both, so a
  // type filter no longer draws the open note's verse twice.
  const [rapidPlacement, setRapidPlacement] = useRapidVersePlacement();
  const rapidInline = rapidPlacement === "inline";

  // ── status filter (Rapid check only) ─────────────────────────────────────
  // Statuses the translator hid from the list. Session-local, and kept across
  // chapters: "hide approved" is how someone works through a book. Only
  // Rapid check offers it; the card and list views (the done view among
  // them) ignore it.
  const [hiddenStatuses, setHiddenStatuses] = useState<ReadonlySet<RapidStatusBucket>>(NO_HIDDEN_STATUSES);
  // The status a note's chip shows, minus the open editor's live diff (the
  // open note is always listed, so its live state never decides anything).
  // noteChip below resolves through this too, so filter and chip agree.
  const noteChipStatus = useCallback(
    (id: string, r: TnRow, isCurrent: boolean, liveDiff: boolean): FlowChipStatus => {
      const st = statuses[id];
      return resolveFlowChipStatus({
        isCurrent,
        hasLiveDiff: liveDiff,
        draftPresent: draftRowIds.has(id),
        approved: st === "approved",
        skipped: st === "skipped",
        pending: editedIds.has(id) || r.translation_state === "edited",
        aquifer: r.translation_state === "ai_draft" && isAquiferDraftRow(r),
        aiDrafted: false,
      });
    },
    [statuses, draftRowIds, editedIds],
  );
  // The notes the status filter chooses from: the type filter's matches, or
  // the whole chapter.
  const statusCandidates = useMemo(
    () => (typeFilter ? typeMatchIdx : (queueIds ?? []).map((_, i) => i)),
    [typeFilter, typeMatchIdx, queueIds],
  );
  const bucketAt = useCallback(
    (i: number): RapidStatusBucket => {
      const id = queueIds?.[i];
      const r = id ? rowById.get(id) : undefined;
      return id && r ? rapidStatusBucket(noteChipStatus(id, r, false, false)) : "draft";
    },
    [queueIds, rowById, noteChipStatus],
  );
  // Menu counts: every note the status filter chooses from, by status.
  const statusCounts = useMemo(() => {
    const counts = new Map<RapidStatusBucket, number>();
    if (!rapid) return counts;
    for (const i of statusCandidates) {
      const b = bucketAt(i);
      counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    return counts;
  }, [rapid, statusCandidates, bucketAt]);
  const statusFilterOn =
    rapid && view !== "done" && [...hiddenStatuses].some((b) => rapidStatusOffered(b, statusCounts));
  // Either filter turns Rapid check's list chapter-wide; every cursor
  // movement then maps through visibleIdx. With neither, the original code
  // paths run untouched.
  const filterOn = typeFilter != null || statusFilterOn;
  const statusMatchIdx = useMemo(
    () => (statusFilterOn ? rapidStatusMatches(statusCandidates, bucketAt, hiddenStatuses) : statusCandidates),
    [statusFilterOn, statusCandidates, bucketAt, hiddenStatuses],
  );
  const visibleIdx = useMemo(
    () =>
      statusFilterOn
        ? withOpenNote(statusMatchIdx, cursor, !typeFilter || typeMatchIdx.includes(cursor))
        : typeMatchIdx,
    [statusFilterOn, statusMatchIdx, cursor, typeFilter, typeMatchIdx],
  );
  // A new status choice moves off an open note it hides, to the next shown
  // note (else the first). With nothing shown the open note stays alone.
  const applyHiddenStatuses = (next: ReadonlySet<RapidStatusBucket>) => {
    setHiddenStatuses(next);
    if (next.size === 0) return;
    const matches = rapidStatusMatches(statusCandidates, bucketAt, next);
    if (matches.length === 0 || matches.includes(cursor)) return;
    setCursor(matches.find((i) => i > cursor) ?? matches[0]);
  };
  // Clicking another row's note text moves the cursor AND opens its editor.
  // The hydration effect closes the editor when the row changes, so the open
  // waits until that row has settled (its draft is loaded), then applies.
  const [editRequest, setEditRequest] = useState<string | null>(null);
  useEffect(() => {
    if (!editRequest || !row) return;
    if (row.id !== editRequest) {
      // The cursor moved on (J/K) before that row settled: drop the request
      // so a later visit does not open the editor unasked.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the open must wait for the hydration effect above to settle the row (rendering it would be undone by that effect's setEditing(false)); clearing a stale request belongs to the same post-commit step.
      setEditRequest(null);
      return;
    }
    if (settledKey !== `${rowKey("tn", book, row.id)}#${reloadNonce}`) return;
    setEditRequest(null);
    if (!editLocked) setEditing(true);
  }, [editRequest, row, settledKey, book, reloadNonce, editLocked]);

  // Entering edit mode focuses the textarea without letting the browser's own
  // autoFocus scroll fire mid-keyboard-open (which, combined with the
  // same-frame height change on phones, loses the user's place); we drive the
  // scroll ourselves, a frame later, once layout has settled. On wide/desktop
  // layouts we only reveal the editor if it's actually off-screen (matching
  // the old autoFocus behavior); on phone we center it, then re-center once
  // more when the on-screen keyboard finishes opening (visualViewport
  // 'resize'), since that resize can happen after our first scroll.
  useEffect(() => {
    if (!editing) return;
    editorInputRef.current?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(() => {
      editorContainerRef.current?.scrollIntoView({ block: wide ? "nearest" : "center" });
    });
    let vv: VisualViewport | undefined;
    let onResize: (() => void) | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    if (!wide) {
      vv = window.visualViewport ?? undefined;
      if (vv) {
        onResize = () => {
          editorContainerRef.current?.scrollIntoView({ block: "center" });
          vv?.removeEventListener("resize", onResize!);
        };
        vv.addEventListener("resize", onResize);
        timeout = setTimeout(() => {
          vv?.removeEventListener("resize", onResize!);
        }, 1500);
      }
    }
    return () => {
      cancelAnimationFrame(raf);
      if (vv && onResize) vv.removeEventListener("resize", onResize);
      if (timeout) clearTimeout(timeout);
    };
  }, [editing, wide]);

  // ── outbox reconciliation ────────────────────────────────────────────────
  useEffect(
    () =>
      onOutboxResult((op, result) => {
        if (op.target.kind !== "row" || op.target.rowKind !== "tn" || op.target.book !== book) {
          return;
        }
        const rowId = op.target.id;
        if (result.kind === "ok") {
          setChapterLock((prev) => (prev?.rowId === rowId ? null : prev));
          // A saved assistant edit sets the note's circle from the saved row,
          // also when it saved after Apply stopped waiting (#886 item 4).
          const saved = { action: op.action, expectedState: op.expectedState, target: op.target };
          setStatuses((prev) => statusesAfterAssistantSave(prev, saved, result.updated as TnRow | null, chapter));
          return;
        }
        if (result.kind === "locked") {
          setChapterLock({ body: result.lockBody, rowId });
          return;
        }
        // The server refused an assistant edit because the note changed since
        // the proposal (#883 item 1), also when the refusal came after Apply
        // stopped waiting: show the note's approval as the server has it.
        if (result.kind === "fatal" && result.reason === "state_mismatch") {
          const current = result.current as { chapter?: number; translation_state?: string | null; trashed_at?: number | null } | undefined;
          if (current?.chapter === chapter) setStatuses((prev) => statusesAfterRefusal(prev, rowId, current));
          return;
        }
        // Only a settled conflict is a question for the user: the outbox
        // auto-heals the healable ones and still notifies listeners.
        if (result.kind === "conflict" && op.status === "conflict") {
          setConflictRowId(op.target.id);
        }
      }),
    [book, chapter, t],
  );

  // ── scripture context ────────────────────────────────────────────────────
  const sourceByVerse = data?.verses?.UHB ?? data?.verses?.UGNT;
  const sourceIndex = useMemo(() => buildVerseIndex(sourceByVerse), [sourceByVerse]);
  const ultIndex = useMemo(() => buildVerseIndex(data?.verses?.ULT), [data?.verses]);
  const ustIndex = useMemo(() => buildVerseIndex(data?.verses?.UST), [data?.verses]);

  const hebrew = isHebrewBook(book);
  const sourceLabel = hebrew ? t("flowTranslate.hebrew") : t("flowTranslate.greek");
  const sourceDir: "ltr" | "rtl" = hebrew ? "rtl" : "ltr";

  // A multi-verse note (ref_raw bridged, e.g. "13:26-27") must show the source
  // and ULT/UST text of every verse it covers, not just its leading verse — the
  // single-verse `Index[row.verse]` lookup silently dropped the rest (issue
  // #341). `noteCoveredVerses` returns `[row.verse]` for the common singleton
  // (and for intro rows), so those lanes are unchanged.
  const coveredVerses = useMemo(() => (row ? noteCoveredVerses(row) : []), [row]);
  // A free-text `ref_raw` typo like "1:1-200" would paint the whole chapter into
  // BOTH lanes of one card (issue #385). Clamp what a single card renders to a
  // sane number of verses — real bridged notes span a handful — without touching
  // NOTE_SPAN_CAP or the lock/checkoff paths that key off the full covered list.
  const renderCovered = useMemo(() => clampCoveredForRender(coveredVerses), [coveredVerses]);
  const ultLane = useMemo(
    () => coveredLaneSlices(ultIndex, sourceIndex, renderCovered.verses),
    [ultIndex, sourceIndex, renderCovered.verses],
  );
  const ustLane = useMemo(
    () => coveredLaneSlices(ustIndex, sourceIndex, renderCovered.verses),
    [ustIndex, sourceIndex, renderCovered.verses],
  );
  const ultText = ultLane.plainText;
  const ustText = ustLane.plainText;
  // The source ULT lane rides the same slice/highlight pipeline: en_ult is
  // aligned to the same UHB/UGNT the note's quote is in, so the quote lights
  // up in the English text exactly as it does in the project lanes.
  const sourceUltIndex = useMemo(() => buildVerseIndex(sourceUlt.verses), [sourceUlt.verses]);
  const sourceUltLane = useMemo(
    () => coveredLaneSlices(sourceUltIndex, sourceIndex, renderCovered.verses),
    [sourceUltIndex, sourceIndex, renderCovered.verses],
  );
  const sourceUltText = sourceUltLane.plainText;

  // The mockup highlights the note's phrase inside both scripture lanes. The
  // phrase is derived from the row's original-language quote through the same
  // alignment lookup the classic editor highlights with — never guessed.
  //
  // Marking is PER TOKEN (issue #323), like the classic surfaces: the lane text
  // is rendered from the verse tree and every `\w` token whose
  // `text|occurrence` key is highlighted gets its own <mark>. The old
  // contiguous-substring search over plain_text highlighted nothing when the
  // matched words scattered, and hit the wrong instance for occurrence > 1.
  //
  // Across a bridged note's span each verse is highlighted on its own —
  // occurrence numbers are per verse, so one combined tree double-marks tokens
  // that share a surface form across the boundary (#344 review).
  const rowQuote = row?.quote ?? null;
  const rowOccurrence = row?.occurrence ?? 1;
  const ultSegments = useMemo(
    () => flowLaneSegmentsAcross(ultLane.slices, rowQuote, rowOccurrence),
    [ultLane, rowQuote, rowOccurrence],
  );
  const ustSegments = useMemo(
    () => flowLaneSegmentsAcross(ustLane.slices, rowQuote, rowOccurrence),
    [ustLane, rowQuote, rowOccurrence],
  );
  const sourceUltSegments = useMemo(
    () => flowLaneSegmentsAcross(sourceUltLane.slices, rowQuote, rowOccurrence),
    [sourceUltLane, rowQuote, rowOccurrence],
  );
  // The same slices, joined word-by-word onto the original (#431). Computed
  // only while the alignment strip is shown, so #430's plain lane pays nothing.
  const sourceUltStrip = useMemo(
    () =>
      ultAlignmentOn
        ? buildAlignmentStrip(
            // A bridged en_ult row can't be joined verse-by-verse; the model
            // says so (null) and the plain lane shows instead.
            sourceUltLane.slices.map((s) => ({ ...s, verseEnd: sourceUltIndex[s.verse]?.verse_end ?? null })),
            rowQuote,
            rowOccurrence,
          )
        : [],
    [ultAlignmentOn, sourceUltLane, sourceUltIndex, rowQuote, rowOccurrence],
  );

  const mark = useCallback(
    (segments: FlowSegment[]): ReactNode => {
      if (segments.length === 0) return null;
      // Plain strings need no key; only the element nodes are keyed.
      return segments.map((seg, i) => {
        // A verse-boundary marker in a multi-verse lane (#387): render it as
        // non-scripture chrome — a muted superscript verse number in the UI
        // font — with `unicode-bidi: isolate` so its Latin digits don't disturb
        // the surrounding RTL scripture, and `role="img"` + a translated
        // aria-label so a screen reader announces "Verse N" once instead of
        // reading the raw `¦N` as part of the verse.
        if (seg.kind === "verseMarker") {
          return (
            <Box
              key={i}
              component="sup"
              role="img"
              aria-label={t("flowScripture.verseBoundary", { verse: seg.verse })}
              sx={{
                fontFamily: (theme) => theme.typography.fontFamily,
                fontSize: "0.72em",
                fontWeight: 700,
                color: "text.secondary",
                mx: "0.3em",
                unicodeBidi: "isolate",
                userSelect: "none",
              }}
            >
              {seg.verse}
            </Box>
          );
        }
        return seg.marked ? (
          <Box
            key={i}
            component="mark"
            sx={{ background: HL, color: "inherit", borderRadius: "3px", paddingInline: "2px" }}
          >
            {seg.text}
          </Box>
        ) : (
          seg.text
        );
      });
    },
    [HL, t],
  );

  // Rapid check's lane ids for the hidden-lanes pref (be:rapidHiddenLanes),
  // keyed by repo so the choice holds across books.
  const laneId = (role: "lit" | "sim", label: string) =>
    (projectConfig?.repos?.[role] || `${role}:${label}`).toLowerCase();
  const litLaneId = laneId("lit", litLabel);
  const simLaneId = laneId("sim", simLabel);
  // Rapid check, "verses inline" placement: each verse group draws its own
  // compact lanes (RapidVerseLanes, #831). Same lanes, order and toggles as
  // the pinned verse block: the source ULT while U / its chip is on and it has
  // loaded, then the project's literal and simplified lanes unless hidden.
  // Built once per data change, not per keystroke.
  const rapidGroupLanes = useMemo<RapidLaneSpec[]>(() => {
    const lanes: RapidLaneSpec[] = [];
    if (sourceUltOn && sourceUlt.status === "ready") {
      lanes.push({ key: "source-ult", label: sourceUltLabel, index: sourceUltIndex });
    }
    if (!rapidHiddenLanes.has(litLaneId)) lanes.push({ key: "lit", label: litLabel, index: ultIndex });
    if (!rapidHiddenLanes.has(simLaneId)) lanes.push({ key: "sim", label: simLabel, index: ustIndex });
    return lanes;
  }, [
    sourceUltOn,
    sourceUlt.status,
    sourceUltLabel,
    sourceUltIndex,
    rapidHiddenLanes,
    litLaneId,
    litLabel,
    ultIndex,
    simLaneId,
    simLabel,
    ustIndex,
  ]);
  // The quotes each inline group marks. With a type filter, every listed
  // note's quote in its verse (#831). Without one there is a single group,
  // the open note's verse, and it marks the open note's quote only, as the
  // pinned block does: marking every note of the verse would paint most of it.
  // Two memos, so that with a filter J/K (which changes the open row) does
  // not rebuild every group's quotes and re-run every group's highlighting.
  const rowVerse = row?.verse ?? 0;
  const rapidOpenVerseQuotes = useMemo(() => {
    const byVerse = new Map<number, FlowQuote[]>();
    if (!rapid || !rapidInline || filterOn || rowVerse <= 0) return byVerse;
    byVerse.set(rowVerse, [{ quote: rowQuote, occurrence: rowOccurrence }]);
    return byVerse;
  }, [rapid, rapidInline, filterOn, rowVerse, rowQuote, rowOccurrence]);
  const rapidFilterQuotes = useMemo(() => {
    const byVerse = new Map<number, FlowQuote[]>();
    if (!rapid || !rapidInline || !filterOn || !queueIds) return byVerse;
    for (const i of visibleIdx) {
      const r = rowById.get(queueIds[i]);
      if (!r || r.verse <= 0) continue;
      const list = byVerse.get(r.verse) ?? [];
      list.push({ quote: r.quote, occurrence: r.occurrence });
      byVerse.set(r.verse, list);
    }
    return byVerse;
  }, [rapid, rapidInline, filterOn, queueIds, visibleIdx, rowById]);
  const rapidGroupQuotes = filterOn ? rapidFilterQuotes : rapidOpenVerseQuotes;

  const englishNote = row ? (sourceNotes.get(row.id)?.note ?? null) : null;

  // ── navigation between cards ─────────────────────────────────────────────
  const nextUnstatused = useCallback(
    (from: number, table: Record<string, CardStatus>): number => {
      if (!queueIds) return -1;
      if (filterOn) {
        // Same cycle — start just after `from`, wrap, check `from` itself
        // last — restricted to the filtered index list.
        const n = visibleIdx.length;
        if (n === 0) return -1;
        const after = visibleIdx.findIndex((i) => i > from);
        const start = after < 0 ? 0 : after;
        for (let k = 0; k < n; k++) {
          const idx = visibleIdx[(start + k) % n];
          if (!table[queueIds[idx]]) return idx;
        }
        return -1;
      }
      for (let i = 1; i <= queueIds.length; i++) {
        const idx = (from + i) % queueIds.length;
        if (!table[queueIds[idx]]) return idx;
      }
      return -1;
    },
    [queueIds, filterOn, visibleIdx],
  );

  const advanceAfter = useCallback(
    (id: string, next: CardStatus) => {
      if (!queueIds) return;
      const table = { ...statuses, [id]: next };
      if (reviewing) {
        if (filterOn) {
          const nxt = visibleIdx.find((i) => i > cursor);
          if (nxt === undefined) setView("done");
          else setCursor(nxt);
          return;
        }
        if (cursor >= queueIds.length - 1) setView("done");
        else setCursor(cursor + 1);
        return;
      }
      const nxt = nextUnstatused(cursor, table);
      if (nxt === -1) {
        // Filtered set exhausted while the wider chapter still has open
        // cards: hold position rather than show the (untrue) chapter-complete
        // view. Without a filter this condition is never taken.
        if (filterOn && queueIds.some((qid) => !table[qid])) return;
        setView("done");
      } else setCursor(nxt);
    },
    [queueIds, statuses, reviewing, cursor, nextUnstatused, filterOn, visibleIdx],
  );

  // Free navigation — one cursor, four drivers: the card stack's Prev/Next,
  // the topbar chevrons, list-row clicks (md+), and touch swipes. With a type
  // filter active, movement maps through visibleIdx; without one, the
  // original clamp arithmetic runs untouched.
  const goPrev = useCallback(() => {
    if (!filterOn) {
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    setCursor((c) => {
      let target = c;
      for (const i of visibleIdx) {
        if (i >= c) break;
        target = i;
      }
      return target;
    });
  }, [filterOn, visibleIdx]);
  const goNext = useCallback(() => {
    if (!filterOn) {
      setCursor((c) => Math.min(total - 1, c + 1));
      return;
    }
    setCursor((c) => visibleIdx.find((i) => i > c) ?? c);
  }, [filterOn, visibleIdx, total]);

  // Disabled logic for every Prev/Next affordance — reduces to the original
  // expressions (cursor === 0 / cursor >= total - 1) when no filter is active.
  const canPrev = filterOn ? visibleIdx.some((i) => i < cursor) : cursor > 0;
  const canNext = filterOn ? visibleIdx.some((i) => i > cursor) : cursor < total - 1;

  // Swipe pages in the TARGET language's reading order (the content being
  // paged), not the UI chrome's — the words screen derives direction the same
  // way. Disabled on the done view: there is no card there to page.
  const targetRtl = projectConfig?.direction === "rtl";
  const swipe = useSwipeNav({
    onPrev: goPrev,
    onNext: goNext,
    enabled: view === "cards" && total > 0 && !focusMode,
    rtl: targetRtl,
  });

  // ── writes ───────────────────────────────────────────────────────────────
  // Save-then-validate, in that order and awaited: /validate does not carry a
  // version, so a PATCH that landed after it would demote the row straight back
  // to 'edited' server-side. The outbox stays the only thing that talks to
  // /api/rows — we just wait for its result before approving.
  async function saveDraft(target: TnRow): Promise<boolean> {
    const patch = { note: escapeNewlines(draftValue) };
    const baseline = { note: escapeNewlines(baselineRef.current) };
    applyLocalRowPatch("tn", target.id, patch as Partial<TnRow & TqRow>);
    sentRef.current = { id: target.id, patch, shown: { note: draftValue } };
    const op = await outbox.enqueueRow("tn", target.id, target.version, patch, { book, baseline });
    const result = await waitForOp(op.id);
    if (result === null) {
      say(t("flowTranslate.queuedNotConfirmed"));
      return false;
    }
    if (result.kind !== "ok") {
      if (result.kind === "conflict") {
        setConflictRowId(target.id);
      } else if (result.kind === "locked") {
        // The outbox dropped the op, so the server row never changed: undo the
        // optimistic patch or the cached row would show unsaved text as saved
        // until a refetch. The typing itself stays in draftValue and the
        // drafts store (issue #561 review R2).
        applyLocalRowPatch("tn", target.id, { note: target.note } as Partial<TnRow & TqRow>);
        setChapterLock({ body: result.lockBody, rowId: target.id });
        say(t("flowTranslate.lockedEditDropped"));
      } else {
        say(t("flowTranslate.saveFailed", { reason: result.reason }));
      }
      return false;
    }
    // The sent text (this render's draftValue), not whatever is typed now.
    setBaseline(draftValue);
    // The outbox's 200 handler clears a draft holding only the saved text, but
    // only one written before it ran. If the row reached a new version between
    // that clear and the baseline move above (a refetch, or the confirmed row
    // landing first), the persist effect re-wrote the saved text as a draft,
    // and it won't re-run for the moved baseline. Drop that draft; newer typing
    // stays (#616 review, #618).
    void drafts.clearRowIfSaved(rowKey("tn", book, target.id), { note: draftValue });
    setEditedIds((prev) => new Set(prev).add(target.id));
    // Mirror the server's demotion locally so the row object stays consistent
    // with what a refetch will report: a content edit demotes an AI draft or a
    // previously-validated target row to 'edited' (see the CASE in
    // api/src/rows.ts — English-root rows with a NULL state are left untouched,
    // so we must not invent an 'edited' state for them). The Pending chip itself
    // is driven by editedIds too, so it shows this session regardless; this keeps
    // translation_state honest for genuine target rows across a refetch.
    if (target.translation_state === "ai_draft" || target.translation_state === "validated") {
      applyLocalRowPatch("tn", target.id, { translation_state: "edited" } as Partial<
        TnRow & TqRow
      >);
    }
    // Saving without approving demotes the row, so drop any prior Approved status.
    setStatuses((prev) => {
      if (prev[target.id] === undefined) return prev;
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    return true;
  }

  // ── quote picker (2026-10-05 header) ─────────────────────────────────────
  // The builder works on one verse: a bridged note's quote lives in its
  // leading verse (row.verse), the same verse the classic NoteCard builds from.
  // Intro/general rows (verse 0) have no quote to pick.
  const quoteVerse = row && row.verse > 0 ? row.verse : null;
  // Leaving the card closes the picker for good (coming back, e.g. by browser
  // back, must not reopen it): adjust during render, no effect.
  const [quoteRowSeen, setQuoteRowSeen] = useState(row?.id);
  if (row?.id !== quoteRowSeen) {
    setQuoteRowSeen(row?.id);
    if (quoteOpenRowId != null) setQuoteOpenRowId(null);
  }
  const quoteOpen = quoteOpenRowId != null && quoteOpenRowId === row?.id;
  const quoteSourceVo = quoteVerse != null ? verseObjectsOf(sourceIndex[quoteVerse]) : null;
  const quoteUltVo = quoteVerse != null ? verseObjectsOf(ultIndex[quoteVerse]) : null;
  const quoteUstVo = quoteVerse != null ? verseObjectsOf(ustIndex[quoteVerse]) : null;
  const quoteSourceUltVo = quoteVerse != null ? verseObjectsOf(sourceUltIndex[quoteVerse]) : null;
  const canPickQuote = Boolean(quoteSourceVo && quoteSourceVo.length > 0);
  const quoteExtraLanes = useMemo<QuoteBuilderExtraLane[] | undefined>(
    () =>
      sourceUltAvailable && quoteSourceUltVo
        ? [{ id: "source-ult", label: sourceUltLabel, verseObjects: quoteSourceUltVo }]
        : undefined,
    [sourceUltAvailable, sourceUltLabel, quoteSourceUltVo],
  );
  // Lexicon hover cards for the source chips — only this verse's words, and
  // only while the picker is open.
  const quoteStrongs = useMemo(
    () => (quoteOpen && quoteSourceVo ? [...new Set(collectStrongs(quoteSourceVo))] : []),
    [quoteOpen, quoteSourceVo],
  );
  const quoteLexicon = useLexicon(quoteStrongs);

  // "Edit alignment" in the quote picker (#942): the aligner opens over this
  // screen in a full-screen dialog, so closing it lands on the same note,
  // in the same view, with the same filters. Its saves go through the outbox,
  // and this screen's useChapter adopts the confirmed verse on its own.
  const [alignAt, setAlignAt] = useState<{ chapter: number; verse: number; mode: "single" | "dual" } | null>(null);
  function openAligner() {
    if (!row || quoteVerse == null) return;
    setQuoteOpenRowId(null);
    setAlignAt({ chapter: row.chapter, verse: quoteVerse, mode: "single" });
  }
  function closeAligner() {
    setAlignAt(null);
    // The picker that opened the aligner is gone; hand focus back to its
    // anchor (Rapid check's pencil), so J/K and Q keep working.
    if (quoteAnchor?.isConnected) quoteAnchor.focus({ preventScroll: true });
  }

  function openQuotePicker() {
    if (!row || !canPickQuote || editLocked) return;
    setQuoteKeys(selectionFromQuote(quoteSourceVo, row.quote, row.occurrence));
    setQuoteOpenRowId(row.id);
  }

  // Its own outbox op on {quote, occurrence}: the note field is not in the
  // patch, so an in-flight or unsaved note edit on the same row is untouched
  // (the outbox threads a confirmed version into the later op, and the
  // baseline lets a 409 caused only by the other field auto-heal). `busy`
  // holds Approve off until it settles: /validate carries no version, so a
  // quote PATCH landing after it would demote the row straight back.
  async function commitQuote() {
    if (!row || busy) return;
    const target = row;
    const built = buildQuoteFromSelection(quoteSourceVo, quoteKeys);
    setQuoteOpenRowId(null);
    if (!built) {
      say(t("flowReview.queue.noSourceWords"));
      return;
    }
    // Unchanged pick → no PATCH: a no-op write would still bump the version
    // and demote an approved row (Shell's commitQuoteBuild guard).
    if (quotePickUnchanged(built, target.quote, target.occurrence)) return;
    const patch = { quote: built.quote, occurrence: built.occurrence };
    const baseline = { quote: target.quote, occurrence: target.occurrence };
    setBusy(true);
    try {
      applyLocalRowPatch("tn", target.id, patch as Partial<TnRow & TqRow>);
      const op = await outbox.enqueueRow("tn", target.id, target.version, patch, { book, baseline });
      const result = await waitForOp(op.id);
      if (result === null) {
        // Still queued: Approve checks this op first (/validate carries no
        // version, so a quote PATCH landing after it would demote the row).
        holdQuoteOp(target, op.id, baseline);
        say(t("flowTranslate.quoteNotConfirmed"));
        return;
      }
      if (result.kind !== "ok") {
        if (result.kind === "conflict") {
          // Held for the user; a keep-mine re-send can still land it later.
          holdQuoteOp(target, op.id, baseline);
          setConflictRowId(target.id);
        } else if (result.kind === "locked") {
          // The outbox dropped the op, so the server row never changed: undo
          // the optimistic patch (same as saveDraft, issue #561 review R2).
          applyLocalRowPatch("tn", target.id, baseline as Partial<TnRow & TqRow>);
          setChapterLock({ body: result.lockBody, rowId: target.id });
          say(t("flowTranslate.lockedEditDropped"));
        } else {
          // Refused for good: the strip must not keep a quote the server rejected.
          applyLocalRowPatch("tn", target.id, baseline as Partial<TnRow & TqRow>);
          say(t("flowTranslate.saveFailed", { reason: result.reason }));
        }
        return;
      }
    } finally {
      setBusy(false);
    }
    finishQuoteSave(target);
    setToast(t("flowReview.queue.quoteRebuilt"));
  }

  // Finish a quote op that had not settled (timed out, or held as a
  // conflict) when it does, for local display only — Approve's guard reads
  // the outbox itself (quoteOpPending). A late 200 gets the local demotion
  // the server applied; a late refusal restores the commit-time quote.
  function holdQuoteOp(target: TnRow, opId: string, baseline: Record<string, unknown>) {
    let offDrop: () => void = () => {};
    const offResult = onOutboxResult((op, result) => {
      if (op.id !== opId || result.kind === "retry" || result.kind === "conflict") return;
      offResult();
      offDrop();
      if (result.kind === "ok") {
        finishQuoteSave(target);
      } else {
        applyLocalRowPatch("tn", target.id, baseline as Partial<TnRow & TqRow>);
      }
    });
    offDrop = onOpDropped((op) => {
      if (op.id !== opId) return;
      offResult();
      offDrop();
    });
  }

  // Local mirror of a confirmed quote save.
  function finishQuoteSave(target: TnRow) {
    // Same server-side demotion as a note-text save (see saveDraft).
    if (target.translation_state === "ai_draft" || target.translation_state === "validated") {
      applyLocalRowPatch("tn", target.id, { translation_state: "edited" } as Partial<
        TnRow & TqRow
      >);
    }
    setEditedIds((prev) => new Set(prev).add(target.id));
    setStatuses((prev) => {
      if (prev[target.id] === undefined) return prev;
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
  }

  // Any quote/occurrence op for this row still in the outbox, in any status
  // (queued, timed out, held as a conflict, failed). Approving now would let
  // it land after the version-less /validate and demote the row again. Read
  // from the outbox itself so a second commit or a remount can't lose it;
  // an unreadable outbox refuses (fail closed).
  async function quoteOpPending(rowId: string): Promise<boolean> {
    const ops = await outbox.listWithUncommitted().catch(() => null);
    if (!ops) return true;
    return ops.some(
      (o) =>
        o.target.kind === "row" &&
        o.target.rowKind === "tn" &&
        o.target.book === book &&
        o.target.id === rowId &&
        o.action === "patch" &&
        !!o.patch &&
        typeof o.patch === "object" &&
        ("quote" in o.patch || "occurrence" in o.patch),
    );
  }

  // Resolves true when the note was approved (the bulk Approve counts it).
  // `stay` (bulk Approve) keeps the cursor and skips the toast: moving to the
  // next open note mid-run would replace the rows the bulk action is on.
  async function handleApprove(opts?: { stay?: boolean }): Promise<boolean> {
    if (!row || busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      if (await quoteOpPending(row.id)) {
        say(t("flowTranslate.quotePendingApprove"));
        return false;
      }
      if (hasDiff && !(await saveDraft(row))) return false;
      const updated = await api.validateNote(row.id, book, true);
      applyLocalRowReplacement("tn", updated);
      setStatuses((prev) => ({ ...prev, [row.id]: "approved" }));
      setEditing(false);
      if (!opts?.stay) {
        setToast(t("flowTranslate.toastApproved"));
        advanceAfter(row.id, "approved");
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        say(t("flowTranslate.approveNeedsDraft"));
      } else if (err instanceof ApiError && isChapterLockedBody(err.body)) {
        // A stale tab that missed the translate lock (issue #602).
        setChapterLock({ body: err.body, rowId: row.id });
        say(t("flowTranslate.noteLockedByTranslate"));
      } else {
        say(
          t("flowTranslate.approveFailed", {
            status: err instanceof ApiError ? err.status : t("flowTranslate.genericError"),
          }),
        );
      }
    } finally {
      setBusy(false);
    }
    return false;
  }

  // Rapid check's status circle on a row that is NOT the open one. Only the
  // open row has its text in memory, so a row with unsaved typing (a draft in
  // the store) or any write still in the outbox is refused rather than
  // approved: /validate sends no version, so approving the server text while
  // the user's edit waits elsewhere would approve the wrong words, and a PATCH
  // landing after it would demote the row again (see handleApprove).
  async function approveOtherRow(id: string) {
    if (busy || id === row?.id) return;
    if (draftRowIds.has(id)) {
      say(t("flowTranslate.rapid.openToSave"));
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const ops = await outbox.listWithUncommitted().catch(() => null);
      const pending =
        !ops ||
        ops.some(
          (o) =>
            o.target.kind === "row" &&
            o.target.rowKind === "tn" &&
            o.target.book === book &&
            o.target.id === id,
        );
      if (pending) {
        say(t("flowTranslate.rapid.savePending"));
        return;
      }
      // This row was never opened, so approve exactly what is on screen: the
      // version and state shown. A peer's edit (or a set-aside) since then is
      // refused with a 409 instead of being approved unseen.
      const shown = rowById.get(id);
      const shownState =
        shown?.translation_state === "ai_draft" || shown?.translation_state === "edited"
          ? shown.translation_state
          : undefined;
      const updated = await api.validateNote(id, book, true, {
        expectedVersion: shown?.version,
        expectedState: shownState,
      });
      applyLocalRowReplacement("tn", updated);
      setStatuses((prev) => ({ ...prev, [id]: "approved" }));
      setToast(t("flowTranslate.toastApproved"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && !isChapterLockedBody(err.body)) {
        say(t("flowTranslate.rapid.changedElsewhere"));
        void refetch();
      } else if (err instanceof ApiError && err.status === 404) {
        say(t("flowTranslate.approveNeedsDraft"));
      } else if (err instanceof ApiError && isChapterLockedBody(err.body)) {
        setChapterLock({ body: err.body, rowId: id });
        say(t("flowTranslate.noteLockedByTranslate"));
      } else {
        say(
          t("flowTranslate.approveFailed", {
            status: err instanceof ApiError ? err.status : t("flowTranslate.genericError"),
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  // Rapid check: clicking an approved row's circle takes the approval back.
  // The row goes to 'edited', not its earlier 'ai_draft': a person has
  // reviewed it, which is what /validate value=0 records. Pinned to the
  // version, state and updated_at on screen, so an approval that already
  // changed elsewhere is reported, not overwritten. A state flip does not
  // bump the version, so only updated_at catches a peer's un-approve plus
  // re-approve since this row was shown. Nothing to confirm: clicking the
  // circle again re-approves, and the toast says what happened.
  async function unapproveRow(id: string) {
    if (busy) return;
    const shown = rowById.get(id);
    if (!shown) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api.validateNote(id, book, false, {
        expectedVersion: shown.version,
        expectedState: "validated",
        expectedUpdatedAt: shown.updated_at,
      });
      applyLocalRowReplacement("tn", updated);
      setStatuses((prev) => {
        if (prev[id] === undefined) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setToast(t("flowTranslate.rapid.unapprove.done"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // The statuses table is seeded once per chapter, so a refetch alone
        // would keep the circle filled: clear it when the server says the
        // row is no longer approved.
        const current = (err.body as { current?: { translation_state?: string | null } } | null)?.current;
        if (current && current.translation_state !== "validated") {
          setStatuses((prev) => {
            if (prev[id] !== "approved") return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
        say(t("flowTranslate.rapid.unapprove.changedElsewhere"));
        void refetch();
      } else {
        say(
          t("flowTranslate.rapid.unapprove.failed", {
            status: err instanceof ApiError ? err.status : t("flowTranslate.genericError"),
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  // "Save" persists the edit to the server without approving it. Editing a note
  // is not the same as finishing it: a translator can save progress and approve
  // later, and the row then carries the Pending chip. This replaced "Done",
  // which only closed the editor and never touched the server — a close that
  // looked like a save but wasn't.
  async function handleSave() {
    if (!row || busy) return;
    if (!hasDiff) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      if (await saveDraft(row)) {
        setEditing(false);
        setToast(t("flowTranslate.toastSaved"));
      }
    } finally {
      setBusy(false);
    }
  }

  // "Not needed" is the existing tn soft-trash, relabelled: the card leaves the
  // queue but the row stays recoverable for the team's later review (and the
  // nightly job is what finally tombstones it).
  async function handleNotNeeded() {
    if (!row || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      // Pinned to the version and state on screen (#837): a colleague's edit
      // or approval since then is refused with a 409 instead of being set
      // aside unseen.
      // Always sent, null included: null pins "still has no state".
      const shownState = row.translation_state ?? null;
      const updated = await api.trashNote(row.id, book, { expectedVersion: row.version, expectedState: shownState });
      applyLocalRowReplacement("tn", updated);
      setStatuses((prev) => ({ ...prev, [row.id]: "skipped" }));
      setEditing(false);
      // A trashed row must not leave an orphan draft behind (#349), and must
      // not keep showing the user's discarded text if advanceAfter holds
      // position (type filter exhausted). Snap both the editor value and the
      // baseline to server truth — the same derivation the hydration effect
      // uses — so hasDiff drops, the current-row chip reads "Not needed"
      // instead of "Edited", and there's no stale-closure window if the user
      // types while the request is in flight. Also explicitly clear the
      // IndexedDB draft so it stops counting toward the "N unsaved" reminder
      // — the persist effect can't clear it once the cursor advances and
      // re-keys to the next row (the drafts.clear immediately below).
      const next = unescapeNewlines(updated.note);
      setDraftValue(next);
      setBaseline(next);
      void drafts.clear(rowKey("tn", book, row.id));
      setToast(t("flowTranslate.toastNotNeeded"));
      advanceAfter(row.id, "skipped");
    } catch (err) {
      if (err instanceof ApiError && isChapterLockedBody(err.body)) {
        setChapterLock({ body: err.body, rowId: row.id });
        say(t("flowTranslate.noteLockedByTranslate"));
        return;
      }
      // Only a version_mismatch means a colleague changed the note; any other
      // 409 (workspace_mismatch, say) falls through to the generic failure.
      const current = versionMismatchRow<TnRow>(err);
      if (current) {
        // The row as it is now goes on screen at once, then the open note
        // reloads: its editor re-hydrates only on a reload-counter bump.
        applyLocalRowReplacement("tn", current);
        say(t("flowTranslate.rapid.changedElsewhere"));
        reloadOpenRow();
        return;
      }
      say(
        t("flowTranslate.notNeededFailed", {
          status: err instanceof ApiError ? err.status : t("flowTranslate.genericError"),
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  const redoBlockedReason = tnRedoBlockedReason(row, {
    aiUnavailable,
    noNoteSelected: t("flowTranslate.noNoteSelected"),
    needsSupportRef: t("flowTranslate.redoNeedsSupportRef"),
    needsQuote: t("flowTranslate.redoNeedsQuote"),
    quickNeedsOrgKey: QUICK_DRAFTS_NEED_ORG_KEY ? t("ai.needsOrgKey") : null,
  });

  const clearIntroRedoTimer = useCallback(() => {
    if (introRedoTimerRef.current != null) {
      window.clearTimeout(introRedoTimerRef.current);
      introRedoTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearIntroRedoTimer(), [clearIntroRedoTimer]);

  // Settle the in-flight intro Redo only for the job/row we started. Shared by
  // onComplete, a post-start already-terminal check, and the stuck-spinner timeout.
  const settleIntroRedo = useCallback(
    (
      job: { job_id: string; state: string; error_message?: string | null; apply_skipped_json?: string | null },
      opts?: { timedOut?: boolean },
    ) => {
      const pending = pendingIntroRedoRef.current;
      if (!pending || job.job_id !== pending.jobId) return;
      if (!redoingRef.current && !opts?.timedOut) return;
      clearIntroRedoTimer();
      pendingIntroRedoRef.current = null;
      setIntroRedoRowId(null);
      redoingRef.current = false;
      setRedoing(false);
      if (opts?.timedOut) {
        say(t("flowTranslate.redoTimedOut"), "warning");
        return;
      }
      const outcome = redoOutcome(job, pending.rowId);
      if (outcome === "kept") {
        // The job finished but left this note alone: someone changed it after
        // the job was queued (#601). Nothing new landed, so the draft stays.
        say(t("flowTranslate.redoKeptYourEdit"), "info");
      } else if (outcome === "english") {
        // The AI returned the English note unchanged, so the draft was not
        // applied (#794). Nothing new landed; the note keeps its text.
        say(t("flowTranslate.redoSameAsEnglish"), "warning");
      } else if (outcome === "drafted") {
        void drafts.clear(rowKey("tn", book, pending.rowId));
        void refetch().then(() => setReloadNonce((n) => n + 1));
        setToast(t("flowTranslate.toastNewDraft"));
      } else {
        say(
          t("flowTranslate.redoFailed", {
            status: job.error_message ?? job.state,
          }),
        );
      }
    },
    [book, clearIntroRedoTimer, refetch, say, t],
  );

  // Intro Redo lands through the pipeline store (async), not a response body.
  useEffect(
    () =>
      pipelineStore.onComplete((job) => {
        if (job.pipeline_type !== "translate") return;
        settleIntroRedo(job);
      }),
    [settleIntroRedo],
  );

  // Cancel (and dismiss) drop the job from the store WITHOUT a completion event
  // — onComplete only fires on done/failed transitions. Without this the
  //  spinner would sit until the 15-minute timeout (codex P2 on #300).
  useEffect(
    () =>
      pipelineStore.subscribe((list) => {
        const pending = pendingIntroRedoRef.current;
        if (!pending) return;
        const job = list.find((j) => j.job_id === pending.jobId);
        if (job && job.state !== "cancelled") return;
        settleIntroRedo({ job_id: pending.jobId, state: "cancelled" });
      }),
    [settleIntroRedo],
  );

  async function handleRedo() {
    if (!row || !data || redoing || redoBlockedReason) return;
    // settleIntroRedo may run sync on the post-start already-terminal race before React re-renders; a stale false would drop the settle.
    redoingRef.current = true;
    setRedoing(true);
    setNotice(null);
    // Pipeline Redo stays spinning until settleIntroRedo; tn-quick (and any
    // failure / early return) clears it in finally.
    let keepSpinningForPipeline = false;
    try {
      if (tnRedoUsesPipeline(row)) {
        // Chapter intros (N:intro → verse 0, chapter ≥ 1). Book front:intro
        // (chapter 0) is out of scope for this flows screen — startChapter
        // must be positive on the pipeline start route.
        const started = await pipelineStore.start({
          pipelineType: "translate",
          book,
          startChapter: chapter,
          endChapter: chapter,
          sessionKey: getSessionKey(),
          translate: { rowIds: [row.id] },
        });
        pendingIntroRedoRef.current = { jobId: started.jobId, rowId: row.id };
        setIntroRedoRowId(row.id);
        // Close the editor: the incoming draft replaces this row's text, and the
        // lock below keeps it closed until the job settles.
        setEditing(false);
        keepSpinningForPipeline = true;
        clearIntroRedoTimer();
        // Scale the stuck-spinner budget to what start() actually returned. An
        // `already_running` answer means we latched onto a broader in-flight
        // job (chapter-wide, ~1h) instead of a fresh single-row run; the old
        // fixed 15-minute timer misreported that healthy job as a `timeout`
        // failure (#376). A `queued` answer gets the same long budget: the
        // job waits behind other work first (since #757, often the covering
        // ~1h job). A cancel/dismiss still settles early via the store
        // subscriptions; this timer is only the last-resort backstop.
        introRedoTimerRef.current = window.setTimeout(() => {
          settleIntroRedo(
            { job_id: started.jobId, state: "failed", error_message: "timeout" },
            { timedOut: true },
          );
        }, introRedoTimeoutMs(started.status));
        // Race: completion may have fired before the ref was set. If the
        // store already shows a terminal row, settle now instead of spinning.
        const existing = pipelineStore.get(started.jobId);
        if (
          existing &&
          (existing.state === "done" ||
            existing.state === "cancelled" ||
            existing.state === "failed")
        ) {
          settleIntroRedo(existing);
        } else {
          say(t("flowTranslate.redoStarted"), "info");
        }
        return;
      }
      const built = buildTnQuickRequest(row, data);
      if (!built.ok) {
        say(
          built.error.reason === "missing_ult_verse"
            ? t("flowTranslate.noLaneTextForAi", { label: litLabel })
            : built.error.reason === "missing_ust_verse"
              ? t("flowTranslate.noLaneTextForAi", { label: simLabel })
              : // The two unalignable-quote reasons need DIFFERENT copy: the
                // English-path advice ("copy the support phrase") is meaningless
                // for a Hebrew/Greek quote, and the original-language advice is
                // meaningless for an English phrase. This screen used to collapse
                // both onto one diagnostic-only string, leaving the demo surface
                // the only place with no remediation (#360); Shell/ReviewQueue
                // already split them (#346). Both interpolate {{label}} rather
                // than hardcoding "ULT" (#7 — BSOJ/Arabic).
                built.error.reason === "source_quote_not_found"
                ? t("flowTranslate.sourceQuoteNotAligned", { label: litLabel })
                : built.error.reason === "hebrew_not_found"
                  ? t("flowTranslate.quoteNotAligned", { label: litLabel })
                  : t("flowTranslate.redoMissingData"),
        );
        return;
      }
      const res = await api.tnQuick(built.request);
      setDraftValue(res.note);
      setEditing(false);
      setToast(t("flowTranslate.toastNewDraft"));
      if (res.warnings.length > 0) say(res.warnings.join(" "), "info");
    } catch (err) {
      clearIntroRedoTimer();
      pendingIntroRedoRef.current = null;
      setIntroRedoRowId(null);
      const code =
        err instanceof ApiError && err.body && typeof err.body === "object" && "error" in err.body
          ? String((err.body as { error?: unknown }).error)
          : "";
      if (isAiProviderNotConfigured(err)) {
        // Intro Redo runs the translate pipeline, which needs this org's own AI
        // key (#551). Not latched like the case below: a verse note's Redo goes
        // through tn-quick, which this does not affect.
        say(t("pipeline.aiKeyNotConfigured"));
      } else if (isAiNeedsOrgKey(err)) {
        // #551: tn-quick is switched off. Not latched: intro Redo still works.
        say(t("ai.needsOrgKey"));
      } else if (redoErrorIsAiUnconfigured(code)) {
        // Calm and specific: this workspace simply has no AI drafting yet. This
        // is the ONE case that greys Redo permanently — it's genuinely not set
        // up and won't be mid-session. Nothing else on the screen is affected.
        setAiUnavailable(t("flowTranslate.aiUnavailable"));
      } else {
        // Everything else — including a bare 503/502 from an overloaded bot or a
        // relayed Anthropic overload — is TRANSIENT. Surface a retryable notice
        // and leave Redo enabled. Latching aiUnavailable on a bare 503 here used
        // to disable Redo for the whole session on a single upstream hiccup,
        // with only a faint caption to explain it (the "greyed out and nothing
        // happened" report).
        say(
          t("flowTranslate.redoFailed", {
            status: err instanceof ApiError ? err.status : t("flowTranslate.genericError"),
          }),
        );
      }
    } finally {
      if (!keepSpinningForPipeline) {
        redoingRef.current = false;
        setRedoing(false);
      }
    }
  }

  function reloadRow() {
    setConflictRowId(null);
    void refetch().then(() => setReloadNonce((n) => n + 1));
  }

  // Refetch, then re-seed the open note from the new data. The counter bumps
  // even if the refetch fails (useChapter's refetch reports its own errors),
  // so no rejection is left unhandled and the editor still re-hydrates.
  function reloadOpenRow() {
    void refetch()
      .catch(() => undefined)
      .then(() => setReloadNonce((n) => n + 1));
  }

  // AI run for this chapter (#481): top bar on tablet+, account menu on
  // phone; nothing for viewers. After a Door43 import, reload like the
  // conflict path does so the open card re-seeds from the imported text.
  const aiRun = useFlowAiRun({
    book,
    chapter,
    role,
    phone: !isTabletUp,
    onImported: () => void refetch().then(() => setReloadNonce((n) => n + 1)),
  });

  // Rapid check's checkbox bulk actions (#829).
  const rapidBulk = useRapidBulk({
    book,
    chapter,
    currentId: row?.id ?? null,
    hasDiff,
    draftRowIds,
    rowById,
    statuses,
    setStatuses,
    applyLocalRowReplacement,
    refetch,
    reload: reloadOpenRow,
    busy: busy || redoing,
    setBusy,
    setEditing,
    handleApprove,
    aiUnavailable,
    t,
  });

  // ── render gates (every hook above this line, unconditionally) ───────────
  if (status === "error") {
    return (
      <Box sx={{ p: 3, maxWidth: COLUMN_PX, mx: "auto" }}>
        <Alert severity="error">{t("flowTranslate.loadFailed", { book, chapter })}</Alert>
      </Box>
    );
  }
  if (!data || !queueIds) {
    return (
      <Stack alignItems="center" justifyContent="center" sx={{ height: "100%" }}>
        <CircularProgress />
      </Stack>
    );
  }

  const done = view === "done";
  // Rapid check draws only while there is an open note to show; the done view,
  // an empty chapter or an empty type filter fall back to the card layout.
  const rapidReady =
    rapid && !done && total > 0 && row != null && !(typeFilter != null && typeMatchIdx.length === 0);
  const approvedCount = queueIds.filter(
    (id) => statuses[id] === "approved" && !editedIds.has(id),
  ).length;
  const editedCount = queueIds.filter(
    (id) => statuses[id] === "approved" && editedIds.has(id),
  ).length;
  const skippedCount = queueIds.filter((id) => statuses[id] === "skipped").length;

  const aiDrafted = row?.translation_state === "ai_draft" || row?.latest_source === "ai_pipeline";
  // Aquifer-imported rows land as ai_draft with draft_meta_json.source==="aquifer".
  // They are neither AI-bot drafts nor human drafts — surface their provenance so
  // the header and chips don't mislabel them "DRAFT · AI" (issue #295).
  const isAquiferDraft = row?.translation_state === "ai_draft" && isAquiferDraftRow(row);

  // Label copy for a resolved chip status, tn's wording. Precedence itself lives
  // in resolveFlowChipStatus (#348) — this only maps status → tn label. tn does
  // not distinguish an AI draft, so aiDraft/draft share the "draft" label; tn is
  // the only screen with a "skipped" (Not needed) verdict.
  const noteChipLabel = (status: FlowChipStatus): string => {
    switch (status) {
      case "editing":
        return t("flowTranslate.status.edited");
      case "unsaved":
        return t("flowTranslate.status.unsaved");
      case "approved":
        return t("flowTranslate.status.approved");
      case "skipped":
        return t("flowTranslate.notNeeded");
      case "pending":
        return t("flowTranslate.status.pending");
      case "aquifer":
        return t("flowTranslate.status.aquiferImport");
      case "aiDraft":
      case "draft":
        return t("flowTranslate.status.draft");
    }
  };
  // The one chip resolver for tn rows — card (isCurrent) and list-row alike.
  // Unsaved text wins over any saved verdict (#342): the open card by its live
  // diff, every other row by whether a draft is persisted for it.
  const noteChip = (
    id: string,
    r: TnRow,
    isCurrent: boolean,
  ): { kind: FlowStatusKind; label: string } => {
    const status = noteChipStatus(id, r, isCurrent, hasDiff);
    return { kind: flowChipKind(status), label: noteChipLabel(status) };
  };
  // Status filter menu labels: the chip's own wording.
  const statusLabels = Object.fromEntries(
    RAPID_STATUS_BUCKETS.map((b) => [b, noteChipLabel(b)]),
  ) as Record<RapidStatusBucket, string>;
  const chip: { kind: FlowStatusKind; label: string } = row
    ? noteChip(row.id, row, true)
    : { kind: "draft", label: t("flowTranslate.status.draft") };
  const nextChapter = chapter + 1;
  const hasNextChapter = chapterCount === null ? true : nextChapter <= chapterCount;

  const sub = translationMode
    ? t("flowTranslate.subtitleTranslation", {
        book,
        chapter,
        source: (projectConfig?.translationSource?.languageCode ?? "en").toUpperCase(),
        target: targetLabel,
      })
    : t("flowTranslate.subtitle", { book, chapter, target: targetLabel });

  // "N of M" — while a type filter is active, position and count are within
  // the filtered set and the type label is appended ("3 of 12 · metaphor");
  // with no filter this is character-for-character the original string.
  const filteredPos = filterOn ? visibleIdx.indexOf(cursor) : -1;
  const headerCount = filterOn
    ? t("flowTranslate.pagerOfType", {
        index: done
          ? visibleIdx.length
          : visibleIdx.length === 0
            ? 0
            : Math.max(1, filteredPos + 1),
        total: visibleIdx.length,
        type: [
          typeFilter ? isolate(typeLabelOf(typeFilter)) : null,
          statusFilterOn ? t("flowTranslate.rapid.statusFilter.pager") : null,
        ]
          .filter(Boolean)
          .join(" · "),
      })
    : done
      ? t("flowTranslate.pagerOf", { index: total, total })
      : t("flowTranslate.pagerOf", { index: Math.min(cursor + 1, total), total });

  // The current card's article type (detail header pill).
  const rowTypeSlug = row ? typeSlugOf(row.support_reference) : null;

  const cardSx = {
    bgcolor: "background.paper",
    border: "1px solid",
    borderColor: "divider",
    borderRadius: "14px",
    boxShadow: dark
      ? "0 1px 2px rgba(0,0,0,0.3), 0 6px 20px rgba(0,0,0,0.35)"
      : "0 1px 2px rgba(1,66,99,0.05), 0 6px 20px rgba(1,66,99,0.08)",
    paddingBlock: 1.75,
    paddingInline: 2,
    textAlign: "start" as const,
  };

  const labelSx = {
    display: "flex",
    alignItems: "center",
    gap: 1,
    fontSize: "0.6875rem",
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase" as const,
    color: "text.secondary",
    mb: 1,
  };

  // Quiet read-only pill naming the note's tA article type ("metaphor",
  // "merism", …). Full slug rides the title attribute. Muted chip language
  // (skip.soft/skip.ink) — deliberately NOT a FlowStatusChip: this is
  // classification, not status. textTransform/letterSpacing are reset so the
  // pill reads normally inside the uppercase labelSx header row.
  const typePill = (slug: string) => (
    <Box
      component="span"
      // Left to right in every interface: a slug such as $abc would show as abc$.
      dir="ltr"
      title={slug}
      sx={{
        flex: "none",
        maxWidth: 120,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        bgcolor: skip.soft,
        color: skip.ink,
        borderRadius: 999,
        fontSize: "0.6875rem",
        fontWeight: 600,
        lineHeight: 1.6,
        paddingInline: 1,
        paddingBlock: 0.25,
        textTransform: "none",
        letterSpacing: 0,
      }}
    >
      {typeLabelOf(slug)}
    </Box>
  );

  // Compact article-type filter — list-pane header on wide, above the cards
  // on phone. Options are the types present in this chapter's queue, with
  // counts. data-no-swipe: a drag on the select must never page the queue.
  const typeFilterControl =
    typeOptions.length > 0 ? (
      <Box data-no-swipe>
        <Select
          size="small"
          fullWidth
          displayEmpty
          value={typeFilter ?? ""}
          onChange={(e) => {
            const v = e.target.value as string;
            const next = v === "" ? null : v;
            setTypeFilter(next);
            // Land on a note both filters show; the type effect alone would
            // pick the type's first note even if its status is hidden.
            if (next && statusFilterOn) {
              const ofType = queueIds.flatMap((id, i) =>
                typeSlugOf(rowById.get(id)?.support_reference) === next ? [i] : [],
              );
              const m = rapidStatusMatches(ofType, bucketAt, hiddenStatuses);
              if (m.length > 0 && !m.includes(cursor)) setCursor(m.find((i) => i > cursor) ?? m[0]);
            }
          }}
          aria-label={t("flowTranslate.filterAria")}
          sx={{ borderRadius: "10px", fontSize: "0.875rem", bgcolor: "background.paper" }}
        >
          <MenuItem value="">{t("flowTranslate.allTypes")}</MenuItem>
          {typeOptions.map((o) => (
            <MenuItem key={o.slug} value={o.slug} title={o.slug}>
              {/* One child: the menu item is a flex row, which drops the space. */}
              <span>
                <bdi dir="ltr">{o.label}</bdi> ({o.count})
              </span>
            </MenuItem>
          ))}
        </Select>
      </Box>
    ) : null;

  const noteLock = chapterLock && chapterLock.rowId === row?.id ? chapterLock.body : null;

  // Lock, conflict and notice alerts: above the card stack, or pinned above
  // the rapid check list.
  const statusAlerts = (
    <>
  {(translateLockJob || noteLock) && (
    // A chapter-wide translate run (from the pipeline store) makes the
    // editor read-only; any other lock is reported by a refused save,
    // on the note it was refused for (issue #606).
    <LockBanner
      pipelineType={translateLockJob?.pipeline_type ?? noteLock?.pipelineType ?? null}
      startedAt={translateLockJob?.created_at ?? noteLock?.startedAt ?? null}
    />
  )}
  {rowTranslateLocked && !translateLockJob && !noteLock && (
    // A single-note or verse-range redraft covers this note only: say so
    // here instead of a chapter-wide banner (issue #606).
    <Alert severity="info">{t("flowTranslate.noteLockedByTranslate")}</Alert>
  )}

  {row && conflictRowId === row.id && (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" onClick={reloadRow}>
          {t("flowTranslate.reloadNote")}
        </Button>
      }
    >
      {t("flowTranslate.conflictNotice")}
    </Alert>
  )}

  {notice && (
    <Alert severity={notice.severity} onClose={() => setNotice(null)}>
      {notice.text}
    </Alert>
  )}
    </>
  );

  // The verse block (reference, lane toggles, lanes) and the open editor are
  // shared by the card view and the rapid check layout, so both draw the
  // same scripture and edit through the same state.
  const scriptureCard = row ? (
    <Box sx={cardSx}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
        <Typography
          sx={{ fontSize: "0.875rem", fontWeight: 700, color: REF_COLOR, flex: 1, minWidth: 0 }}
        >
          {row.verse === 0
            ? t("flowTranslate.introRefLong", { book, chapter: row.chapter })
            : // `ref_raw` ("13:26" or bridged "13:26-27") is the authoritative
              // reference and the only place a note's range lives (tn_rows has
              // no verse_end); render it like the classic NoteCard, but only
              // when it names the span the lanes actually show — see
              // noteRefLabel. (issue #341)
              `${book} ${noteRefLabel(row)}`}
        </Typography>
        {sourceUltAvailable && (
          // Toggle for the source ULT lane (#430). A pressed chip rather
          // than a Switch: it sits in the card header next to the
          // reference, and its label IS the lane label it reveals.
          <Chip
            size="small"
            clickable
            variant={showSourceUlt ? "filled" : "outlined"}
            color={showSourceUlt ? "primary" : "default"}
            label={sourceUltLabel}
            aria-pressed={showSourceUlt}
            aria-label={t("flowTranslate.toggleSourceUlt", { label: sourceUltLabel })}
            onClick={() => setShowSourceUlt(!showSourceUlt)}
            sx={{ flex: "none", fontWeight: 700, letterSpacing: "0.04em" }}
          />
        )}
        {sourceUltOn && (
          // Second toggle (#431), beside the lane toggle it depends on:
          // swaps that lane for the read-only alignment strip.
          <Chip
            size="small"
            clickable
            variant={showUltAlignment ? "filled" : "outlined"}
            color={showUltAlignment ? "primary" : "default"}
            label={t("flowTranslate.alignmentChip")}
            aria-pressed={showUltAlignment}
            // The visible text is the accessible name (label-in-name);
            // the longer explanation is a description, not a rename.
            title={t("flowTranslate.toggleSourceUltAlignment", { label: sourceUltLabel })}
            onClick={() => setShowUltAlignment(!showUltAlignment)}
            sx={{ flex: "none", fontWeight: 700 }}
          />
        )}
      </Stack>
      {sourceUltOn &&
        (sourceUlt.status === "ready" && sourceUltText ? (
          ultAlignmentOn && sourceUltStrip && sourceUltStrip.length > 0 ? (
            <UltAlignmentStrip
              // A new note is a new strip: remount drops the old
              // hover/pinned focus (object identity of the slices
              // alone is not a note change).
              key={row.id}
              label={sourceUltLabel}
              slices={sourceUltStrip}
              originalLabel={sourceLabel}
              originalDir={sourceDir}
              labelFontFamily={theme.typography.fontFamily}
              quoteBg={HL}
            />
          ) : (
            <>
              {ultAlignmentOn && sourceUltStrip === null && (
                <Typography
                  variant="caption"
                  data-align-bridged=""
                  sx={{ display: "block", mb: 0.5, color: "text.secondary", fontStyle: "italic" }}
                >
                  {t("flowTranslate.alignmentBridged", { label: sourceUltLabel })}
                </Typography>
              )}
              <Lane
                label={sourceUltLabel}
                text={sourceUltText}
                segments={sourceUltSegments}
                labelFontFamily={theme.typography.fontFamily}
                mark={mark}
              />
            </>
          )
        ) : (
          // Not the Lane's own empty state: that copy talks about an
          // undrafted TARGET lane "in this workspace", which is the wrong
          // story for a published source that simply lacks the verse.
          <Typography
            variant="caption"
            sx={{ display: "block", mb: 1, color: "text.secondary", fontStyle: "italic" }}
          >
            {sourceUlt.status === "error"
              ? t("flowTranslate.sourceLaneUnavailable", { label: sourceUltLabel })
              : sourceUlt.status === "ready"
                ? t("flowTranslate.sourceLaneNoVerse", { label: sourceUltLabel })
                : t("flowTranslate.sourceLaneLoading", { label: sourceUltLabel })}
          </Typography>
        ))}
      <Lane
        label={litLabel}
        text={ultText}
        segments={ultSegments}
        labelFontFamily={theme.typography.fontFamily}
        mark={mark}
      />
      <Lane
        label={simLabel}
        text={ustText}
        segments={ustSegments}
        labelFontFamily={theme.typography.fontFamily}
        mark={mark}
      />
      {renderCovered.clamped && (
        <Typography
          variant="caption"
          sx={{ display: "block", mt: 0.5, color: "text.secondary", fontStyle: "italic" }}
        >
          {t("flowTranslate.laneClampHint", {
            shown: renderCovered.verses.length,
            total: renderCovered.total,
          })}
        </Typography>
      )}
    </Box>
  ) : null;

  const editorField = (
    <>
      <TextField
        inputRef={editorInputRef}
        multiline
        fullWidth
        minRows={4}
        value={draftValue}
        onChange={(e) => setDraftValue(e.target.value)}
        // Direction follows the *content*, not the project language:
        // dir="auto" lets first-strong-character detection pick RTL for
        // genuine Arabic and LTR for English placeholder text, so LTR
        // content in an RTL-target project no longer bidi-mangles (#256).
        // Never an sx `direction` (stylis inverts it under an RTL UI; PR #53).
        disabled={editLocked}
        inputProps={{ dir: "auto" }}
        sx={{
          "& .MuiOutlinedInput-root": {
            bgcolor: "action.hover",
            borderRadius: "9px",
            // Arabic a size larger, as in the read-only note (arabicScriptSize).
            fontSize: arabicFontSize("0.97rem", editsArabicScript(draftValue, projectConfig?.languageCode)),
            lineHeight: 1.55,
          },
          "& .MuiOutlinedInput-notchedOutline": {
            borderWidth: "1.5px",
            borderColor: INSPIRE,
          },
        }}
      />
      <Stack direction="row" justifyContent="flex-end" spacing={0.5} sx={{ mt: 1 }}>
        {rapidReady && hasDiff && (
          // Rapid check only: put the note back to its saved text. The
          // persist effect then clears this row's stored draft (draftValue
          // equals the baseline again), the same path a type-back takes, so
          // nothing comes back after a reload. The server is not touched.
          <Button
            disabled={busy || redoing}
            onClick={() => {
              setDraftValue(baseline);
              setEditing(false);
            }}
            sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700 }}
          >
            {t("flowTranslate.rapid.editor.discard")}
          </Button>
        )}
        {rapidReady && (
          // Rapid check only: close the editor and keep the typing as an
          // unsaved draft, exactly what Esc does.
          <Button
            onClick={() => setEditing(false)}
            title={t("flowTranslate.rapid.editor.closeTitle")}
            sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700, gap: 0.75 }}
          >
            {t("flowTranslate.rapid.editor.close")}
            <Box
              component="kbd"
              sx={{
                fontFamily: "ui-monospace, Menlo, monospace",
                fontSize: "0.6875rem",
                fontWeight: 400,
                border: "1px solid",
                borderColor: "divider",
                borderBottomWidth: 2,
                borderRadius: "4px",
                paddingInline: "4px",
              }}
            >
              Esc
            </Box>
          </Button>
        )}
        <Button
          // editLocked: a lock that arrived mid-edit (a translate run
          // now holds this note) disables Save too, not just entering
          // edit mode; the typing waits in the drafts store (#561).
          disabled={busy || redoing || editLocked}
          onClick={() => void handleSave()}
          startIcon={<SaveIcon />}
          sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700 }}
        >
          {t("flowTranslate.save")}
        </Button>
      </Stack>
    </>
  );

  // Everything inside the reading column — identical at every width; only the
  // container differs (phone: the centred column; md+: the detail pane).
  const detailBody = (
    <>
        {statusAlerts}

        {total === 0 ? (
          <Alert severity="info">{t("flowTranslate.noNotesInChapter", { book, chapter })}</Alert>
        ) : done ? (
          <Box sx={{ ...cardSx, textAlign: "center", paddingBlock: 4.5 }}>
            <Box
              component="svg"
              width="96"
              height="96"
              viewBox="0 0 96 96"
              aria-hidden="true"
              sx={{ mx: "auto", display: "block" }}
            >
              <circle cx="48" cy="48" r="46" fill={ok.soft} />
              <circle cx="48" cy="48" r="36" fill={ok.main} />
              <path
                d="M33 49 L44 60 L64 37"
                fill="none"
                stroke="#fff"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Box>
            <Typography component="h2" sx={{ fontSize: "1.375rem", fontWeight: 700, mt: 1.5 }}>
              {t("flowTranslate.chapterComplete", { book, chapter })}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {t("flowTranslate.doneSummary", {
                approved: approvedCount,
                edited: editedCount,
                skipped: skippedCount,
              })}
            </Typography>
            <Stack spacing={1}>
              <Button
                variant="contained"
                disabled={!hasNextChapter}
                onClick={() => {
                  location.hash = `#/notes/${book}/${nextChapter}`;
                }}
                sx={{
                  minHeight: 52,
                  borderRadius: "12px",
                  fontWeight: 700,
                  bgcolor: INSPIRE,
                  color: "#06293B",
                  "&:hover": { bgcolor: INSPIRE_DEEP },
                }}
              >
                {hasNextChapter
                  ? t("flowTranslate.continueToChapter", { chapter: nextChapter })
                  : t("flowTranslate.bookComplete", { book, chapter: nextChapter })}
              </Button>
              <Button
                onClick={() => {
                  setReviewing(true);
                  setCursor(0);
                  setView("cards");
                }}
                sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700 }}
              >
                {t("flowTranslate.reviewAgain")}
              </Button>
            </Stack>
          </Box>
        ) : typeFilter && visibleIdx.length === 0 ? (
          <Alert severity="info">
            {t("flowTranslate.noTypeNotesKeepGoing", {
              type: isolate(typeLabelOf(typeFilter)),
              book,
              chapter,
              allTypes: t("flowTranslate.allTypes"),
            })}
          </Alert>
        ) : !row ? (
          <Box sx={cardSx}>
            <Typography variant="body2" color="text.secondary">
              {t("flowTranslate.rowGone")}
            </Typography>
            <Button
              sx={{ mt: 1 }}
              onClick={() => setCursor((c) => Math.min(c + 1, total - 1))}
              disabled={cursor >= total - 1}
            >
              {t("flowTranslate.nextNote")}
            </Button>
          </Box>
        ) : (
          <>
            {/* original-language quote strip */}
            {(row.quote || canPickQuote) && (
              <Stack direction="row" alignItems="baseline" spacing={1.25} sx={{ paddingInline: 0.25 }}>
                <Typography
                  component="p"
                  sx={{
                    flex: "none",
                    fontSize: "0.656rem",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "text.secondary",
                    m: 0,
                  }}
                >
                  {sourceLabel}
                </Typography>
                <Typography
                  component="p"
                  dir={sourceDir}
                  sx={{
                    fontFamily: SCRIPTURE_FONT_STACK,
                    fontSize: "1.0625rem",
                    m: 0,
                    minWidth: 0,
                    textAlign: "start",
                    flex: 1,
                  }}
                >
                  {row.quote || "—"}
                </Typography>
                {canPickQuote && (
                  // The span: a disabled button fires no events, so the
                  // Tooltip needs a wrapper to hang its listeners on.
                  <Tooltip title={t("flowTranslate.changeQuote")}>
                    <span style={{ flex: "none", alignSelf: "center", display: "inline-flex" }}>
                      <IconButton
                        ref={setQuoteAnchor}
                        size="small"
                        disabled={editLocked || busy}
                        onClick={openQuotePicker}
                        aria-label={t("flowTranslate.changeQuote")}
                        aria-haspopup="dialog"
                        sx={{ color: "text.secondary" }}
                      >
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                )}
              </Stack>
            )}

            {/* scripture */}
            {scriptureCard}

            {(() => {
              // Intro notes (row.verse === 0) render the source + target cards
              // side-by-side on wide screens, mirroring the tA/tW article
              // editor's responsive split (ArticleWorkspace.tsx); per-verse
              // notes keep the original vertical stack (a fragment — no extra
              // DOM node, so their layout is untouched). The grid's column
              // order follows the document direction, so this is RTL-safe.
              const englishSourceCard = (
            /* English source note */
            <Box sx={cardSx}>
              <Typography component="p" sx={labelSx}>
                <Box
                  component="span"
                  sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: INSPIRE }}
                />
                {t("flowTranslate.englishNote")}
              </Typography>
              {englishNote ? (
                <Typography
                  dir="auto"
                  sx={{ fontSize: "0.97rem", lineHeight: 1.55, whiteSpace: "pre-wrap" }}
                >
                  {unescapeNewlines(englishNote)}
                </Typography>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {translationMode
                    ? chapterHasSource(sourcePlan, row.chapter)
                      ? t("flowTranslate.noSourceForNote")
                      : t("flowTranslate.noSourceRepo")
                    : t("flowTranslate.authoringWorkspace")}
                </Typography>
              )}
            </Box>
              );
              const targetDraftCard = (
            /* target draft — the centrepiece */
            <Box ref={editorContainerRef} sx={cardSx}>
              {/* component="div", not "p": this header nests a flex <Box> (the
                  type pill + FlowStatusChip, an MUI Chip = <div>), and a <div>
                  is invalid inside a <p> (validateDOMNesting warning; #336).
                  The sibling <span>-only headers stay as-is. */}
              <Typography component="div" sx={labelSx}>
                <Box
                  component="span"
                  sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: INSPIRE }}
                />
                {isAquiferDraft
                  ? t("flowTranslate.targetDraftAquifer", { target: targetLabel })
                  : aiDrafted
                    ? t("flowTranslate.targetDraftAi", { target: targetLabel })
                    : t("flowTranslate.targetDraft", { target: targetLabel })}
                <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 0.75 }}>
                  {/* read-only article type — classification, not a verb */}
                  {rowTypeSlug && typePill(rowTypeSlug)}
                  <FlowStatusChip kind={chip.kind} label={chip.label} />
                </Box>
              </Typography>

              {editing ? (
                editorField
              ) : (
                <>
                  <Box
                    role="button"
                    tabIndex={0}
                    // dir follows the *content* (dir="auto") so a genuinely Arabic
                    // draft renders RTL while English placeholder text renders LTR
                    // instead of bidi-mangling (see the editor TextField above; #256).
                    dir="auto"
                    onClick={() => {
                      if (!editLocked) setEditing(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (!editLocked) setEditing(true);
                      }
                    }}
                    sx={{
                      cursor: editLocked ? "default" : "text",
                      borderRadius: "6px",
                      paddingBlock: 0.25,
                      paddingInline: 0.5,
                      marginBlock: -0.25,
                      marginInline: -0.5,
                      fontSize: arabicFontSize("0.97rem", startsArabicScript(draftValue)),
                      lineHeight: 1.55,
                      whiteSpace: "pre-wrap",
                      textAlign: "start",
                      "&:hover": { background: HL },
                    }}
                  >
                    {draftValue.trim().length > 0 ? (
                      draftValue
                    ) : (
                      <Box component="em" sx={{ color: "text.secondary" }}>
                        {t("flowTranslate.emptyDraftTap", { target: targetLabel })}
                      </Box>
                    )}
                  </Box>
                  <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                    {t("flowTranslate.tapToEdit")}
                  </Typography>
                </>
              )}

              {aiUnavailable && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                  {aiUnavailable}
                </Typography>
              )}
            </Box>
              );
              return row.verse === 0 ? (
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                    gap: 1.5,
                    alignItems: "start",
                  }}
                >
                  {englishSourceCard}
                  {targetDraftCard}
                </Box>
              ) : (
                <>
                  {englishSourceCard}
                  {targetDraftCard}
                </>
              );
            })()}

            {/* previous / next — hidden in phone focus mode (keyboard-up
                editing) so the editor gets the room */}
            {!focusMode && (
              <Stack direction="row" justifyContent="space-between" spacing={1.25}>
                <Button
                  startIcon={<ChevronLeftIcon sx={chevronFlip} />}
                  disabled={!canPrev}
                  onClick={goPrev}
                  sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700 }}
                >
                  {t("flowTranslate.previous")}
                </Button>
                <Button
                  endIcon={<ChevronRightIcon sx={chevronFlip} />}
                  disabled={!canNext}
                  onClick={goNext}
                  sx={{ minHeight: 44, color: "text.secondary", fontWeight: 700 }}
                >
                  {t("flowTranslate.next")}
                </Button>
              </Stack>
            )}
          </>
        )}
    </>
  );

  // List preview: first non-empty line, with markdown chrome stripped (leading
  // #s, ** pairs) so intro notes don't read "# Zechariah 1 General Notes".
  const previewLine = (raw: string): string =>
    (raw.split("\n").find((l) => l.trim()) ?? "")
      .replace(/^#{1,6}\s*/, "")
      .replace(/\*\*/g, "")
      .trim();

  // One list-pane row (md+ only): verse ref · one-line preview · status chip.
  // Selecting a row moves the SAME cursor the phone's Prev/Next drives.
  const listRow = (id: string, idx: number) => {
    const r = rowById.get(id);
    if (!r) {
      return (
        <Box key={id} sx={{ ...cardSx, opacity: 0.72, paddingBlock: 1.25 }}>
          <Typography variant="body2" color="text.secondary">
            {t("flowTranslate.rowGoneShort")}
          </Typography>
        </Box>
      );
    }
    const typeSlug = typeSlugOf(r.support_reference);
    // Same resolver as the card (#348): unsaved text (the open card's live diff,
    // or a persisted draft on any other row) is checked ahead of the
    // approved/skipped verdicts, so it's never hidden behind "Approved".
    const rowChip = noteChip(id, r, id === currentId);
    const isSelected = !done && idx === cursor;
    // Preview the TARGET text — what the translator wrote (their live draft
    // for the open card, else the row's saved note), falling back to the
    // English source note. NEVER the quote: Hebrew/Greek in a one-line
    // preview reads as noise (2026-08-10 markup round).
    const targetText = id === currentId ? draftValue : unescapeNewlines(r.note);
    const sourceNote = sourceNotes.get(id)?.note;
    const preview =
      previewLine(targetText) || (sourceNote ? previewLine(unescapeNewlines(sourceNote)) : "");
    return (
      <Box
        key={id}
        component="button"
        type="button"
        aria-current={isSelected ? "true" : undefined}
        onClick={() => {
          setCursor(idx);
          setView("cards");
        }}
        sx={{
          ...cardSx,
          display: "flex",
          alignItems: "center",
          gap: 1.5,
          width: "100%",
          cursor: "pointer",
          font: "inherit",
          color: "inherit",
          paddingBlock: 1.25,
          ...(isSelected
            ? { borderColor: INSPIRE, bgcolor: alpha(INSPIRE, dark ? 0.12 : 0.06) }
            : {}),
          "&:hover": { borderColor: INSPIRE },
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: "0.97rem" }}>
            {r.verse === 0
              ? t("flowTranslate.introRef", { chapter: r.chapter })
              : // Same range-aware label as the card's chip, so a bridged row
                // reads "13:26-27" in the list too (#344 review).
                noteRefLabel(r)}
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            dir="auto"
            sx={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          >
            {preview || t("flowTranslate.nothingDrafted")}
          </Typography>
        </Box>
        {typeSlug && typePill(typeSlug)}
        <FlowStatusChip kind={rowChip.kind} label={rowChip.label} />
        <ChevronRightIcon fontSize="small" sx={{ color: "text.secondary", flex: "none", ...chevronFlip }} />
      </Box>
    );
  };

  // Action bar — the three verbs. Phone: fixed to the viewport bottom; md+:
  // anchored inside the detail pane (sticky at its bottom, pinned there by
  // margin-block-start:auto when the content is short — the words screen's
  // pane pattern). `trailing` lets Rapid check put its Assistant button at
  // the end of the same row.
  const renderActionBar = (trailing?: ReactNode) =>
    !done && total > 0 && row ? (
        <Box
          component="footer"
          // Guard the verbs from the swipe surface: a horizontal drag that
          // starts on Approve / Not needed / Redo must never page the queue.
          data-no-swipe
          sx={
            wide
              ? {
                  position: "sticky",
                  insetBlockEnd: 0,
                  zIndex: 10,
                  marginBlockStart: "auto",
                  bgcolor: "background.paper",
                  borderBlockStart: "1px solid",
                  borderColor: "divider",
                }
              : {
                  position: "fixed",
                  insetBlockEnd: 0,
                  insetInline: 0,
                  zIndex: theme.zIndex.appBar,
                  bgcolor: "background.paper",
                  borderBlockStart: "1px solid",
                  borderColor: "divider",
                }
          }
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{
              maxWidth: wide ? "none" : COLUMN_PX,
              mx: "auto",
              paddingInline: wide ? 2.5 : 2,
              paddingBlockStart: rapidReady ? 1 : 1.5,
              paddingBlockEnd: rapidReady ? 1 : wide ? 1.5 : "calc(12px + env(safe-area-inset-bottom))",
            }}
          >
            {/* 32px: the button's own padding and border, so the row keeps its widths. */}
            <Tooltip title={redoBlockedReason ?? ""}>
              <span style={{ flex: "1 1 32px", display: "flex" }}>
                <Button
                  variant="outlined"
                  disabled={redoBlockedReason !== null || redoing || busy}
                  title={redoBlockedReason ?? t("flowTranslate.redoTooltip")}
                  onClick={() => void handleRedo()}
                  startIcon={
                    <AutoAwesomeIcon
                      sx={
                        redoing
                          ? { animation: "be-spin 0.8s linear infinite", "@keyframes be-spin": { to: { transform: "rotate(360deg)" } } }
                          : undefined
                      }
                    />
                  }
                  sx={{
                    flex: 1,
                    minHeight: rapidReady ? 36 : 50,
                    borderRadius: "12px",
                    fontWeight: 700,
                    color: ACCENT,
                    borderColor: INSPIRE,
                    borderWidth: "1.5px",
                  }}
                >
                  {t("flowTranslate.redo")}
                </Button>
              </span>
            </Tooltip>
            <Button
              // A chapter-wide translate run would write the AI draft into the
              // set-aside note, so the server refuses it (issue #602); so does
              // a single-note redraft covering this note (#606).
              disabled={busy || redoing || editLocked}
              onClick={() => void handleNotNeeded()}
              sx={{
                flex: 1,
                minHeight: rapidReady ? 36 : 50,
                borderRadius: "12px",
                fontWeight: 700,
                bgcolor: skip.soft,
                color: skip.ink,
                "&:hover": { bgcolor: skip.soft },
              }}
            >
              {t("flowTranslate.notNeeded")}
            </Button>
            <Button
              // Neither an unsaved edit nor the approval can land while a
              // chapter-wide translate run holds the chapter: the run would
              // undo the approval when it applies, so the server refuses both
              // (issues #561, #602). The same holds for a single-note or
              // verse-range redraft covering this note (#606). Typing waits in
              // the draft store.
              disabled={busy || redoing || editLocked}
              onClick={() => void handleApprove()}
              startIcon={<CheckIcon />}
              sx={{
                flex: 1.4,
                minHeight: rapidReady ? 36 : 50,
                borderRadius: "12px",
                fontWeight: 700,
                bgcolor: ok.main,
                color: "#fff",
                "&:hover": { bgcolor: ok.main, filter: "brightness(0.95)" },
              }}
            >
              {t("flowTranslate.saveApprove")}
            </Button>
            {trailing}
          </Stack>
        </Box>
    ) : null;
  const actionBar = renderActionBar();

  // Rapid check rows: the open note's verse, or with a type filter every
  // matching note in the chapter (grouped by verse in the list). Both come
  // from the frozen queue, so order and counts match the card view.
  const rapidRows: RapidCheckRow[] = !rapidReady
    ? []
    : (filterOn ? visibleIdx : queueIds.map((_, i) => i)).flatMap((i) => {
        const id = queueIds[i];
        const r = rowById.get(id);
        if (!r) return [];
        if (!filterOn && (r.chapter !== row.chapter || r.verse !== row.verse)) return [];
        const isCurrent = id === currentId;
        const st = statuses[id];
        const liveEdit = (isCurrent && hasDiff) || (!isCurrent && draftRowIds.has(id));
        // Same source as the status chip (noteChip), so circle and chip agree.
        const approved = st === "approved" && !liveEdit;
        const blocked = !isCurrent && draftRowIds.has(id);
        const slug = typeSlugOf(r.support_reference);
        const english = sourceNotes.get(id)?.note;
        return [
          {
            id,
            idx: i,
            verse: r.verse,
            refLabel: r.verse === 0 ? t("flowTranslate.introRef", { chapter: r.chapter }) : noteRefLabel(r),
            typeSlug: slug,
            typeLabel: slug ? typeLabelOf(slug) : null,
            chip: noteChip(id, r, isCurrent),
            quote: r.quote ?? "",
            englishNote: english ? unescapeNewlines(english) : null,
            targetText: isCurrent ? draftValue : unescapeNewlines(r.note),
            isCurrent,
            approved,
            approvable: !approved && !blocked && st !== "skipped" && (isApprovableRow(r) || (isCurrent && hasDiff)),
            blocked,
          },
        ];
      });

  // Verse navigation in rapid check: every verse of the chapter that has
  // notes (only matching notes under a type filter), in queue order. Moving
  // lands on the verse's first note through the same cursor the rows use, so
  // drafts stash and hydrate exactly as they do on J/K. Not through the URL:
  // a hash change clears the type filter and seeks by verse number.
  const rapidStops: (RapidVerseStop & { idx: number })[] = [];
  if (rapidReady && queueIds) {
    for (const i of filterOn ? visibleIdx : queueIds.map((_, n) => n)) {
      const r = rowById.get(queueIds[i]);
      if (!r) continue;
      const key = `${r.chapter}:${r.verse}`;
      const last = rapidStops[rapidStops.length - 1];
      if (last?.key === key) {
        last.count += 1;
        continue;
      }
      rapidStops.push({
        key,
        idx: i,
        count: 1,
        label: r.verse === 0 ? t("flowTranslate.introRef", { chapter: r.chapter }) : `${r.chapter}:${r.verse}`,
      });
    }
  }
  const rapidStopKey = row ? `${row.chapter}:${row.verse}` : null;
  const rapidStopAt = rapidStops.findIndex((s) => s.key === rapidStopKey);
  const rapidGoStop = (key: string) => {
    const stop = rapidStops.find((s) => s.key === key);
    if (!stop) return;
    setCursor(stop.idx);
    setView("cards");
  };
  const rapidPrevStop = rapidStopAt > 0 ? rapidStops[rapidStopAt - 1] : null;
  const rapidNextStop = rapidStopAt >= 0 && rapidStopAt < rapidStops.length - 1 ? rapidStops[rapidStopAt + 1] : null;

  // The lanes of rapid check's compact verse block. Each project lane hides
  // on its own, keyed by its repo so the choice holds across books. The
  // source ULT lane keeps its own toggle (be:showSourceUlt, the U key), so the
  // chip and U always agree.
  // (laneId, litLaneId and simLaneId are defined above rapidGroupLanes,
  // which hides the per-verse group lanes by the same keys.)
  const rapidLanes: RapidLane[] = !rapidReady
    ? []
    : [
        ...(sourceUltAvailable
          ? [
              {
                id: "source-ult",
                label: sourceUltLabel,
                shown: showSourceUlt,
                onToggle: () => setShowSourceUlt(!showSourceUlt),
                toggleLabel: t("flowTranslate.toggleSourceUlt", { label: sourceUltLabel }),
                bodyHasLabel: ultAlignmentOn && sourceUltStrip != null && sourceUltStrip.length > 0,
                text: sourceUltText,
                segments: sourceUltSegments,
                // The same states the card view's source lane shows.
                body:
                  sourceUlt.status === "ready" && sourceUltText ? (
                    ultAlignmentOn && sourceUltStrip && sourceUltStrip.length > 0 && row ? (
                      <UltAlignmentStrip
                        key={row.id}
                        label={sourceUltLabel}
                        slices={sourceUltStrip}
                        originalLabel={sourceLabel}
                        originalDir={sourceDir}
                        labelFontFamily={theme.typography.fontFamily}
                        quoteBg={HL}
                      />
                    ) : undefined
                  ) : (
                    <Typography variant="caption" sx={{ color: "text.secondary", fontStyle: "italic" }}>
                      {sourceUlt.status === "error"
                        ? t("flowTranslate.sourceLaneUnavailable", { label: sourceUltLabel })
                        : sourceUlt.status === "ready"
                          ? t("flowTranslate.sourceLaneNoVerse", { label: sourceUltLabel })
                          : t("flowTranslate.sourceLaneLoading", { label: sourceUltLabel })}
                    </Typography>
                  ),
                caption:
                  ultAlignmentOn && sourceUltStrip === null ? (
                    <Typography
                      variant="caption"
                      data-align-bridged=""
                      sx={{ display: "block", color: "text.secondary", fontStyle: "italic" }}
                    >
                      {t("flowTranslate.alignmentBridged", { label: sourceUltLabel })}
                    </Typography>
                  ) : undefined,
              },
            ]
          : []),
        {
          id: litLaneId,
          label: litLabel,
          shown: !rapidHiddenLanes.has(litLaneId),
          // Until the project config arrives the id is a placeholder: a
          // toggle then would be saved under the wrong key, so the chip waits.
          disabled: !projectConfig,
          onToggle: () => setRapidHiddenLane(litLaneId, !rapidHiddenLanes.has(litLaneId)),
          toggleLabel: t("flowTranslate.rapid.cols.laneToggle", { label: litLabel }),
          text: ultText,
          segments: ultSegments,
        },
        {
          id: simLaneId,
          label: simLabel,
          shown: !rapidHiddenLanes.has(simLaneId),
          disabled: !projectConfig,
          onToggle: () => setRapidHiddenLane(simLaneId, !rapidHiddenLanes.has(simLaneId)),
          toggleLabel: t("flowTranslate.rapid.cols.laneToggle", { label: simLabel }),
          text: ustText,
          segments: ustSegments,
        },
      ];
  const rapidVerseBlock =
    rapidReady && row ? (
      <RapidVerseBlock
        reference={
          row.verse === 0 ? t("flowTranslate.introRefLong", { book, chapter: row.chapter }) : `${book} ${noteRefLabel(row)}`
        }
        stops={rapidStops}
        currentKey={rapidStopKey}
        onGoTo={rapidGoStop}
        lanes={rapidLanes}
        mark={mark}
        showLanes={!rapidInline}
        controls={
          <>
            {typeFilterControl && (
              <Box sx={{ width: 220, "& .MuiSelect-select": { paddingBlock: "4px" } }}>{typeFilterControl}</Box>
            )}
            {sourceUltOn && !rapidInline && (
              // The card view's alignment-strip toggle (#431), offered while
              // the source lane shows. The inline lanes draw plain text, so
              // the strip (and this chip) belong to the pinned placement.
              <Chip
                size="small"
                clickable
                variant={showUltAlignment ? "filled" : "outlined"}
                color={showUltAlignment ? "primary" : "default"}
                label={t("flowTranslate.alignmentChip")}
                aria-pressed={showUltAlignment}
                title={t("flowTranslate.toggleSourceUltAlignment", { label: sourceUltLabel })}
                onClick={() => setShowUltAlignment(!showUltAlignment)}
                sx={{ flex: "none", fontWeight: 700 }}
              />
            )}
            <RapidVersePlacementToggle value={rapidPlacement} onChange={setRapidPlacement} />
          </>
        }
        footnote={
          renderCovered.clamped ? (
            <Typography variant="caption" sx={{ display: "block", mt: 0.25, color: "text.secondary", fontStyle: "italic" }}>
              {t("flowTranslate.laneClampHint", { shown: renderCovered.verses.length, total: renderCovered.total })}
            </Typography>
          ) : undefined
        }
      />
    ) : null;

  return (
    <Box
      sx={{
        height: "100%",
        minHeight: 0,
        textAlign: "start",
        ...(wide
          ? { display: "flex", flexDirection: "column", overflow: "hidden" }
          : { overflowY: "auto" }),
      }}
    >
      {/* topbar — rendered into the global flow bar via FlowHeader (#299).
          Hidden in phone focus mode — an active edit on a narrow viewport
          gets the keyboard-constrained screen to itself. */}
      {/* Outside the focus-mode conditional: entering focus mode must not
          drop an open AI-run dialog, toast or account-menu item. */}
      {aiRun.action}
      {!focusMode && (
      <FlowHeader>
        <Box sx={{ maxWidth: wide ? 1440 : COLUMN_PX, mx: "auto", paddingInline: isTabletUp ? 2 : 1, paddingBlock: rapidReady ? 1 : 1.5 }}>
          <Stack direction="row" alignItems="center" spacing={isTabletUp ? 1.25 : 0.5}>
            <IconButton
              aria-label={t("flowTranslate.backToPackage", { book })}
              onClick={() => {
                location.hash = `#/package/${book}`;
              }}
              sx={{ bgcolor: skip.soft, width: 34, height: 34, flex: "none" }}
            >
              <ChevronLeftIcon fontSize="small" sx={chevronFlip} />
            </IconButton>
            <Box sx={isTabletUp ? { minWidth: 0 } : PHONE_TITLE_SX}>
              <Typography component="h1" sx={{ fontSize: "1.0625rem", fontWeight: 700, m: 0 }}>
                {isTabletUp ? t("flowTranslate.title") : t("common.passageRef", { book, chapter })}
              </Typography>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ m: 0 }}>
                {isTabletUp ? sub : t("flowTranslate.title")}
              </Typography>
            </Box>
            <Box sx={{ flex: 1 }} />
            <Typography
              variant="body2"
              sx={{
                fontWeight: 600,
                color: "text.secondary",
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
                ...(isTabletUp ? {} : PHONE_COUNT_SX),
              }}
            >
              {headerCount}
            </Typography>
            {/* Verse view entry point (#447): jump to the alignment-joined
                original/literal/simplified fidelity surface for the active
                card's verse. Disabled only when no card is in focus (done
                state or an empty chapter); on an intro/general note (chapter or
                verse 0) it clamps to verse 1 of that chapter rather than
                no-opping (#453) — same behavior as the questions screen. */}
            {isTabletUp && (
              <IconButton
                size="small"
                aria-label={t("flowTranslate.openVerseView")}
                disabled={!row}
                onClick={() => {
                  if (row) location.hash = `#/verse/${book}/${Math.max(1, row.chapter)}/${Math.max(1, row.verse)}`;
                }}
                sx={{ flex: "none" }}
              >
                <ViewColumnIcon fontSize="small" />
              </IconButton>
            )}
            {rapidRoom && (
              // Rapid check (1200px and up): the dense, keyboard-driven list.
              // Remembered per browser (editorPrefs).
              <Chip
                size="small"
                clickable
                variant={rapidPref ? "filled" : "outlined"}
                color={rapidPref ? "primary" : "default"}
                label={t("flowTranslate.rapid.toggle")}
                aria-pressed={rapidPref}
                title={t("flowTranslate.rapid.toggleTitle")}
                onClick={() => setRapidPref(!rapidPref)}
                sx={{ flex: "none", fontWeight: 700 }}
              />
            )}
            {aiRun.headerButton}
            {/* compact prev/next — same cursor and disabled logic as the card
                stack's Prev/Next; chevrons flip under RTL (the scripture
                screen's scaleX pattern). 2026-08-10 markup round. */}
            <IconButton
              size="small"
              aria-label={t("flowTranslate.previousNote")}
              disabled={done || !canPrev}
              onClick={goPrev}
              sx={{ flex: "none" }}
            >
              <ChevronLeftIcon fontSize="small" sx={chevronFlip} />
            </IconButton>
            <IconButton
              size="small"
              aria-label={t("flowTranslate.nextNote")}
              disabled={done || !canNext}
              onClick={goNext}
              sx={{ flex: "none" }}
            >
              <ChevronRightIcon fontSize="small" sx={chevronFlip} />
            </IconButton>
          </Stack>
          <Box
            sx={{
              height: 4,
              borderRadius: "2px",
              bgcolor: skip.soft,
              mt: 1.25,
              overflow: "hidden",
            }}
          >
            <Box
              sx={{
                height: "100%",
                borderRadius: "2px",
                bgcolor: INSPIRE,
                transition: "width 0.35s ease",
                width: total === 0 ? "0%" : `${(statusedCount / total) * 100}%`,
              }}
            />
          </Box>
        </Box>
      </FlowHeader>
      )}

      {rapidReady ? (
        <NotesRapidCheck
          rows={rapidRows}
          groupByVerse={filterOn}
          renderGroupLanes={
            rapidInline
              ? (v, refLabel) => (
                  <RapidVerseLanes
                    verse={v}
                    // Without a filter the one group is the open note's verse:
                    // a bridged note ("13:26-27") shows every verse it covers,
                    // as the pinned block does (#341).
                    verses={filterOn ? undefined : renderCovered.verses}
                    refLabel={refLabel}
                    lanes={rapidGroupLanes}
                    sourceIndex={sourceIndex}
                    quotes={rapidGroupQuotes.get(v) ?? NO_QUOTES}
                    mark={mark}
                  />
                )
              : undefined
          }
          onTogglePlacement={() => setRapidPlacement(rapidInline ? "top" : "inline")}
          book={book}
          sourceLabel={sourceLabel}
          sourceDir={sourceDir}
          targetLabel={targetLabel}
          englishAvailable={translationMode}
          showEnglish={!rapidHiddenCols.has("english")}
          onToggleEnglish={() => setRapidHiddenCol("english", !rapidHiddenCols.has("english"))}
          showQuote={!rapidHiddenCols.has("quote")}
          onToggleQuote={() => setRapidHiddenCol("quote", !rapidHiddenCols.has("quote"))}
          onToggleSourceUlt={sourceUltAvailable ? () => setShowSourceUlt(!showSourceUlt) : null}
          header={
            <Stack spacing={1}>
              {statusAlerts}
              {rapidVerseBlock}
            </Stack>
          }
          // The type filter sits on the verse block's control line instead;
          // this line says what the status filter hides.
          filterControl={
            statusFilterOn ? (
              <RapidStatusFilterLine
                hidden={hiddenStatuses}
                counts={statusCounts}
                labels={statusLabels}
                shown={visibleIdx.length}
                total={statusCandidates.length}
                onShowAll={() => applyHiddenStatuses(NO_HIDDEN_STATUSES)}
              />
            ) : null
          }
          statusFilter={
            <RapidStatusFilterMenu
              hidden={hiddenStatuses}
              counts={statusCounts}
              labels={statusLabels}
              onChange={applyHiddenStatuses}
            />
          }
          editor={editorField}
          editing={editing}
          editorContainerRef={editorContainerRef}
          footer={renderActionBar}
          busy={busy || redoing}
          editLocked={editLocked}
          onSelect={(idx) => {
            setCursor(idx);
            setView("cards");
          }}
          onEdit={(idx) => {
            if (idx === cursor) {
              if (!editLocked) setEditing(true);
              return;
            }
            setCursor(idx);
            setView("cards");
            setEditRequest(queueIds[idx]);
          }}
          onApprove={(id) => void (id === currentId ? handleApprove() : approveOtherRow(id))}
          onUnapprove={(id) => void unapproveRow(id)}
          onOpenQuote={canPickQuote ? openQuotePicker : null}
          quoteAnchorRef={setQuoteAnchor}
          quoteOpen={quoteOpen}
          onNext={goNext}
          onPrev={goPrev}
          onPrevVerse={rapidPrevStop ? () => rapidGoStop(rapidPrevStop.key) : null}
          onNextVerse={rapidNextStop ? () => rapidGoStop(rapidNextStop.key) : null}
          onApproveCurrent={() => void handleApprove()}
          onStartEdit={() => {
            if (!editLocked) setEditing(true);
          }}
          onStopEdit={() => setEditing(false)}
          assistant={{
            chapter,
            rows: () =>
              (queueIds ?? []).flatMap((id) => {
                const r = rowById.get(id);
                return r && r.trashed_at == null && statuses[id] !== "skipped" ? [r] : [];
              }),
            describeId: (id) => {
              const r = rowById.get(id);
              if (!r) return null;
              return {
                label: r.verse === 0 ? t("flowTranslate.introRef", { chapter: r.chapter }) : noteRefLabel(r),
                before: r.note ?? "",
              };
            },
            onApply: (sel, snapshot) =>
              rapidBulk.applyAssistant({
                edits: editsWithVersions(sel.edits, snapshot.versions),
                approve: sel.approve,
                notNeeded: sel.notNeeded,
                versions: snapshot.versions,
                states: snapshot.states,
              }),
          }}
          bulk={{
            onApprove: rapidBulk.approve,
            onRedo: rapidBulk.redo,
            onNotNeeded: rapidBulk.notNeeded,
            running: rapidBulk.running,
            // The translate job redrafts from the English notes, which only a
            // translation workspace has.
            redoBlocked: aiUnavailable ?? (translationMode ? null : t("flowTranslate.rapid.bulk.redoNeedsTranslation")),
            result: rapidBulk.result,
            onUndo: rapidBulk.undo,
            onDismiss: rapidBulk.dismiss,
          }}
          selectionScope={chapterKey}
        />
      ) : wide ? (
        /* desk (the words screen's md+ pattern): 1440px centred grid — the
           note queue as a scrollable list pane on the inline-start side, the
           card stack in a panel-chromed detail pane. Grid column order follows
           the document direction, so this is RTL-safe as-is. */
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            width: "100%",
            maxWidth: 1440,
            mx: "auto",
            display: "grid",
            gridTemplateColumns: "minmax(340px, 380px) minmax(0, 1fr)",
            gap: 2.5,
            paddingInline: 2,
            paddingBlockStart: 1.5,
            paddingBlockEnd: 2,
          }}
        >
          {/* list pane */}
          <Box
            sx={{
              minHeight: 0,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 1.25,
              paddingInline: 0.25,
              paddingBlockEnd: 2,
            }}
          >
            {typeFilterControl}
            {total === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ mx: 0.25 }}>
                {t("flowTranslate.noNotesInChapter", { book, chapter })}
              </Typography>
            ) : typeFilter && visibleIdx.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ mx: 0.25 }}>
                {t("flowTranslate.noTypeNotes", {
                  type: isolate(typeLabelOf(typeFilter)),
                  book,
                  chapter,
                })}
              </Typography>
            ) : typeFilter ? (
              visibleIdx.map((i) => listRow(queueIds[i], i))
            ) : (
              queueIds.map(listRow)
            )}
          </Box>
          {/* detail pane */}
          <Box
            sx={{
              minHeight: 0,
              bgcolor: "background.paper",
              border: "1px solid",
              borderColor: "divider",
              borderRadius: "14px",
              overflow: "hidden",
            }}
          >
            <Box
              {...swipe}
              sx={{
                height: "100%",
                minHeight: 0,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <Box
                sx={{
                  width: "100%",
                  flex: "none",
                  paddingInline: 2.5,
                  paddingBlockStart: 2,
                  paddingBlockEnd: 2,
                  display: "flex",
                  flexDirection: "column",
                  gap: 1.5,
                }}
              >
                {detailBody}
              </Box>
              {actionBar}
            </Box>
          </Box>
        </Box>
      ) : (
        <Box
          {...swipe}
          sx={{
            maxWidth: COLUMN_PX,
            mx: "auto",
            paddingInline: 2,
            paddingBlockStart: 2,
            // room for the fixed action bar — collapsed in phone focus mode,
            // where the action bar itself is hidden
            paddingBlockEnd: done ? 4 : focusMode ? 2 : 15,
            display: "flex",
            flexDirection: "column",
            gap: 1.5,
          }}
        >
          {!done && total > 0 && !focusMode && typeFilterControl}
          {detailBody}
        </Box>
      )}
      {!wide && !focusMode && actionBar}

      {row && quoteVerse != null && (
        <QuoteBuilderPopper
          open={quoteOpen}
          anchorEl={quoteAnchor}
          book={book}
          chapter={row.chapter}
          verse={quoteVerse}
          uhbVerseObjects={quoteSourceVo}
          ultVerseObjects={quoteUltVo}
          ustVerseObjects={quoteUstVo}
          extraLanes={quoteExtraLanes}
          lexiconMap={quoteLexicon}
          selectedKeys={quoteKeys}
          onToggleKey={(key) =>
            setQuoteKeys((prev) => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            })
          }
          onSelectKeys={(keys) =>
            setQuoteKeys((prev) => {
              const next = new Set(prev);
              for (const k of keys) next.add(k);
              return next;
            })
          }
          onCancel={() => setQuoteOpenRowId(null)}
          onCommit={() => void commitQuote()}
          onEditAlignment={openAligner}
          manageFocus
        />
      )}
      {alignAt && (
        // Esc is left to the aligner's own dialogs; closing goes through its
        // back button, which asks before dropping unsaved alignment work.
        <Dialog
          open
          fullScreen
          disableEscapeKeyDown
          PaperProps={{ "aria-label": t("dialogs.quoteBuilder.editAlignment") }}
        >
          {/* Inline header: the app's header slot belongs to this screen. */}
          <FlowHeaderSlotContext.Provider value={null}>
            <Suspense
              fallback={
                <Box sx={{ display: "flex", justifyContent: "center", paddingBlock: 6 }}>
                  <CircularProgress size={28} />
                </Box>
              }
            >
              <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100%" }}>
                <TranslateAlignScreen
                  role={role}
                  me={me}
                  onNavigate={onNavigate}
                  book={book}
                  chapter={alignAt.chapter}
                  verse={alignAt.verse}
                  mode={alignAt.mode}
                  hosted={{
                    onClose: closeAligner,
                    onRoute: (v, m) => setAlignAt((a) => (a ? { ...a, verse: v, mode: m } : a)),
                  }}
                />
              </Box>
            </Suspense>
          </FlowHeaderSlotContext.Provider>
        </Dialog>
      )}
      <Snackbar
        open={toast !== null}
        message={toast ?? ""}
        autoHideDuration={1400}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        sx={{ bottom: 96 }}
      />
    </Box>
  );
}
