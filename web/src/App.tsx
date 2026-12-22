import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Box, Button, Chip, CircularProgress, IconButton, Link, Snackbar, Stack, Tooltip, Typography } from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import { Shell } from "./components/Shell";
import { ArticleWorkspace } from "./components/ArticleWorkspace";
import { TopBar } from "./components/TopBar";
import { FlowHeaderSlotContext } from "./components/flows/FlowHeader";
import { FlowAccountAiRunContext, type OpenAiRun } from "./components/flows/FlowAiRunAction";
import { SyncStatusBar } from "./components/SyncStatusBar";
import { PipelineStatusBar } from "./components/PipelineStatusBar";
import { UnsavedToasts } from "./components/UnsavedToasts";
import { draftFlowHash } from "./lib/draftLocation";
import type { DraftMeta } from "./sync/drafts";
import { AccountMenu } from "./components/AccountMenu";
import { TemplateWorkspace } from "./components/TemplateWorkspace";
import { ReviewQueue } from "./components/ReviewQueue";
import { PreferencesWorkspace, ALL_SECTIONS as PREFS_SECTIONS, type Section as PrefsSection } from "./components/PreferencesWorkspace";
import { LocalizationInspector } from "./components/LocalizationInspector";
import { HelpContext } from "./help/HelpContext";
import { HelpButton } from "./help/HelpButton";
import { routeKey as helpRouteKey } from "./help/guideMap";
import { legacyFlowRedirect } from "./lib/legacyFlowRoutes";
import { useBook } from "./hooks/useBook";
import { useAlerts } from "./hooks/useAlerts";
import { useLayoutBand } from "./hooks/useLayoutBand";
import { useAppVersion } from "./hooks/useAppVersion";
import {
  authLogout,
  devSignIn,
  fetchAuthMe,
  onAuthError,
  onAuthRefreshed,
  setReadOnly,
  setIsAdmin,
  setCurrentUserId,
  updateLastLocation,
  type MeResponse,
  type Role,
} from "./sync/api";
import { setPipelineUser } from "./sync/pipelineStore";
import { api } from "./sync/api";
import { getWorkspaceSlug, setWorkspaceSlug, shouldReconcileWorkspace } from "./sync/workspace";
import { adoptBeforeEditors, nothingToAdopt } from "./sync/adoptionGate";
import { needsAdoptionGate } from "./sync/legacyAdoption";
import {
  WorkspaceChoiceDialog,
  markChooseWsPending,
  isChooseWsPending,
} from "./components/WorkspaceChoiceDialog";

type Location =
  | { view: "chapter"; book: string; chapter: number; verse: number; twlRowId?: string | null }
  | { view: "article"; resource: "tw" | "ta"; articleId: string | null }
  | { view: "templates"; templateId: string | null }
  | { view: "preferences"; section: PrefsSection }
  | { view: "review"; book: string; chapter: number }
  | { view: "ai" }
  | { view: "style" }
  | { view: "curate"; templateId: string | null }
  | { view: "books"; book: string | null }
  | { view: "observe" }
  | { view: "verse"; book: string; chapter: number; verse: number }
  | { view: "notes"; book: string; chapter: number; verse: number | null; rowId: string | null }
  | { view: "questions"; book: string; chapter: number; verse: number | null; rowId: string | null }
  | { view: "package"; book: string }
  | { view: "translateWords"; book: string }
  | { view: "translateScripture"; book: string; chapter: number; verse: number | null }
  | { view: "translateAlign"; book: string; chapter: number; verse: number; mode: "single" | "dual" }
  | { view: "admin"; section: "team" | "setup" | "workflow" | "progress" | "review" | "scorecard" | "suggestions" };

// The position (book/chapter/verse) a route represents, for recording the
// user's last location so the Books "Continue" card can jump them back. Returns
// null for routes that carry no working position — the package hub (#/package/
// {BOOK} is a book with no chapter/verse: browsing, not working, so it must not
// overwrite a precise stored position with 1:1) and every non-scripture view.
//
// NOTE on view names (#200): the redesign routes parse to the `translate*`
// views. `#/scripture/{BOOK}[/{CH}[/{VS}]]` → `translateScripture`;
// `#/alignment/{BOOK}/{CH}[/{VS}]` → `translateAlign`. `translateScripture`
// carries the verse when the URL had one (#389); a chapter-only hash still
// records verse 1.
function positionFromLoc(loc: Location): { book: string; chapter: number; verse: number } | null {
  switch (loc.view) {
    case "chapter":
    case "verse":
    case "translateAlign":
      return { book: loc.book, chapter: loc.chapter, verse: loc.verse };
    case "notes":
    case "questions":
    case "translateScripture":
      return { book: loc.book, chapter: loc.chapter, verse: loc.verse ?? 1 };
    default:
      return null;
  }
}

// The Help panel (and the guide JSON it bundles) loads on first open.
// A failed chunk load (stale tab after a deploy) must not reach the top-level
// error boundary, which reloads the page and can lose unsaved edits.
function HelpUnavailable({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Snackbar open={open} onClose={onClose} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
      <Alert severity="warning" onClose={onClose}>
        {t("help.loadFailed")}
      </Alert>
    </Snackbar>
  );
}
const HelpDrawer = lazy(() =>
  import("./help/HelpDrawer").catch(() => ({ default: HelpUnavailable as unknown as typeof import("./help/HelpDrawer").default })),
);

// Flow screens are lazy so their weight isn't paid on the classic editor
// routes.
const AiScreen = lazy(() => import("./components/flows/AiScreen"));
const StyleScreen = lazy(() => import("./components/flows/StyleScreen"));
const CurateScreen = lazy(() => import("./components/flows/CurateScreen"));
const BooksScreen = lazy(() => import("./components/flows/BooksScreen"));
const ObserveScreen = lazy(() => import("./components/flows/ObserveScreen"));
const VerseScreen = lazy(() => import("./components/flows/VerseScreen"));
const TranslateNotesScreen = lazy(() => import("./components/flows/TranslateNotesScreen"));
const TranslateQuestionsScreen = lazy(() => import("./components/flows/TranslateQuestionsScreen"));
const TranslateScriptureScreen = lazy(() => import("./components/flows/TranslateScriptureScreen"));
const TranslateWordsScreen = lazy(() => import("./components/flows/TranslateWordsScreen"));
const PackageHubScreen = lazy(() => import("./components/flows/PackageHubScreen"));
const TranslateAlignScreen = lazy(() => import("./components/flows/TranslateAlignScreen"));
const AdminTeamScreen = lazy(() => import("./components/flows/AdminTeamScreen"));
const AdminSetupScreen = lazy(() => import("./components/flows/AdminSetupScreen"));
const AdminWorkflowScreen = lazy(() => import("./components/flows/AdminWorkflowScreen"));
const AdminProgressScreen = lazy(() => import("./components/flows/AdminProgressScreen"));
const AdminReviewStateScreen = lazy(() => import("./components/flows/AdminReviewStateScreen"));
const AdminDraftScorecardScreen = lazy(() => import("./components/flows/AdminDraftScorecardScreen"));
const AdminSuggestionInboxScreen = lazy(() => import("./components/flows/AdminSuggestionInboxScreen"));

// OBA (Obadiah) is the shortest book in the canon — one chapter, 21 verses.
// Used as the fallback book code for partial routes (e.g. a hash with a
// chapter/verse but no book) and as the initial book for useBook before a
// chapter view is active. The default landing page is Books (#/books), not
// a chapter view, so this no longer controls landing-page load weight.
const DEFAULT_BOOK = "OBA";

// Set when the user explicitly clicks "Sign out". Read at boot to suppress
// the dev-mode silent re-mint and show the signed-out screen instead.
// This is a UX flag only — auth state lives in HttpOnly cookies and is
// gone by the time we read this. Cleared on next successful sign-in.
const SIGNED_OUT_KEY = "bible-editor.signed_out";

// Guards the boot-time workspace reconciliation below from looping forever
// if the server and localStorage can never agree (shouldn't happen, but a
// persistent mismatch must not reload-loop the tab). Cleared once the two
// agree so a later genuine mismatch (e.g. a stale cookie from another tab)
// still gets one reconciliation attempt.
const WS_RECONCILED_KEY = "bible-editor.ws-reconciled";

function wsReconcileTried(): boolean {
  try {
    return sessionStorage.getItem(WS_RECONCILED_KEY) === "1";
  } catch {
    return false; // private mode
  }
}

// Organization name shown (bold) inside the read-only viewer banner. A brand
// name, so it is deliberately NOT a translatable string.
const VIEWER_ORG = "unfoldingWord";

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function parseHash(): Location {
  // Hashes of the old flows screens retired in #173 (bookmarks, history) are
  // rewritten to the screen that does that job now, then parsed as that hash.
  // replaceState doesn't fire hashchange, so the parse below is what renders.
  // Keep the query string: the boot flags (?_choose_ws, ?_auth_denied) are read
  // from it after this runs.
  const legacy = legacyFlowRedirect(location.hash);
  if (legacy) history.replaceState(null, "", location.pathname + location.search + legacy);
  const pm = location.hash.match(/^#\/preferences(?:\/(\w+))?$/);
  if (pm) {
    const s = pm[1] as PrefsSection | undefined;
    return { view: "preferences", section: s && PREFS_SECTIONS.includes(s) ? s : "brief" };
  }
  const am = location.hash.match(/^#\/articles\/(tw|ta)(?:\/(.+))?$/);
  if (am) {
    return {
      view: "article",
      resource: am[1] as "tw" | "ta",
      articleId: decodeURIComponent(am[2] ?? "") || null,
    };
  }
  const tm = location.hash.match(/^#\/templates(?:\/(.+))?$/);
  if (tm) {
    return { view: "templates", templateId: decodeURIComponent(tm[1] ?? "") || null };
  }
  // Legacy #/import[/BOOK[/CH[/VERSE]]] — the standalone IMPORT surface was
  // retired once BooksScreen's "Bring in this book" sheet landed (PR #305's
  // A3; docs/ux-simplification.md §2.1). The book carries over to #/books/:book
  // so a reference-box nav to an un-imported book still lands on that book;
  // the chapter/verse tail is dropped because the new flow opens a book at its
  // package hub (#/package/:book), which is not verse-addressable.
  const im = location.hash.match(/^#\/import(?:\/([A-Za-z0-9]+)(?:\/\d+)?(?:\/\d+)?)?$/);
  if (im) {
    const book = im[1] ? im[1].toUpperCase() : null;
    const next = book ? `#/books/${book}` : "#/books";
    // replaceState doesn't fire hashchange, so the returned Loc below is what
    // renders — this only stops the stale #/import URL from sticking around.
    history.replaceState(null, "", location.pathname + next);
    return { view: "books", book };
  }
  const rv = location.hash.match(/^#\/review\/([A-Za-z0-9]+)(?:\/(\d+))?$/);
  if (rv) {
    return { view: "review", book: rv[1].toUpperCase(), chapter: rv[2] ? parseInt(rv[2], 10) : 1 };
  }
  // Optional ?row={id} tail: the SyncStatusBar "N unsaved" jump menu uses it to
  // land on the exact note holding the draft — a verse can carry several notes,
  // and without the id the screen can only seek to the verse's first card.
  const nt = location.hash.match(/^#\/notes\/([A-Za-z0-9]+)(?:\/(\d+))?(?:\/(\d+))?(?:\?row=([^&]+))?$/);
  if (nt) {
    return {
      view: "notes",
      book: nt[1].toUpperCase(),
      chapter: nt[2] ? parseInt(nt[2], 10) : 1,
      verse: nt[3] ? parseInt(nt[3], 10) : null,
      // Guarded decode: a hand-mangled percent sequence ("?row=%E0") would
      // otherwise throw out of parseHash and blank the app on load. Fall back
      // to the raw capture — a wrong id just degrades to the verse seek.
      rowId: nt[4] ? safeDecode(nt[4]) : null,
    };
  }
  // Optional verse + ?row={id} tail, mirroring the #/notes form above: the
  // SyncStatusBar "N unsaved" jump menu uses them to land on the exact question
  // holding the draft, not just the chapter. The bare #/questions/{book}/{ch}
  // form still parses (verse/rowId null) for backward compatibility.
  const qn = location.hash.match(/^#\/questions\/([A-Za-z0-9]+)(?:\/(\d+))?(?:\/(\d+))?(?:\?row=([^&]+))?$/);
  if (qn) {
    return {
      view: "questions",
      book: qn[1].toUpperCase(),
      chapter: qn[2] ? parseInt(qn[2], 10) : 1,
      verse: qn[3] ? parseInt(qn[3], 10) : null,
      // Guarded decode (see the #/notes case): a mangled percent sequence must
      // not throw out of parseHash and blank the app; a wrong id just degrades
      // to the verse seek.
      rowId: qn[4] ? safeDecode(qn[4]) : null,
    };
  }
  // Flow screens. Parameterless routes are single reserved tokens; none
  // collide with 3-letter USFM book codes in the catch-all below.
  const bk = location.hash.match(/^#\/books(?:\/([A-Za-z0-9]+))?$/);
  if (bk) return { view: "books", book: bk[1] ? bk[1].toUpperCase() : null };
  // Titus-redesign routes. They must sit above the book-code catch-all at the
  // end, which is unanchored and would read "package" or "words" as a book.
  // TranslateScriptureScreen seeks to a deep-linked verse on mount (#389).
  const pk = location.hash.match(/^#\/package\/([A-Za-z0-9]+)$/);
  if (pk) {
    return { view: "package", book: pk[1].toUpperCase() };
  }
  const wb = location.hash.match(/^#\/words\/([A-Za-z0-9]+)$/);
  if (wb) {
    return { view: "translateWords", book: wb[1].toUpperCase() };
  }
  const ts = location.hash.match(/^#\/scripture\/([A-Za-z0-9]+)(?:\/(\d+))?(?:\/(\d+))?$/);
  if (ts) {
    return {
      view: "translateScripture",
      book: ts[1].toUpperCase(),
      chapter: ts[2] ? parseInt(ts[2], 10) : 1,
      verse: ts[3] ? parseInt(ts[3], 10) : null,
    };
  }
  // Redesigned admin desk (#/admin/{section}); AdminDesk renders the rail.
  const ad = location.hash.match(/^#\/admin\/(team|setup|workflow|progress|review|scorecard|suggestions)$/);
  if (ad) {
    return {
      view: "admin",
      section: ad[1] as "team" | "setup" | "workflow" | "progress" | "review" | "scorecard" | "suggestions",
    };
  }
  // The desk More-tools screens, under #/admin/* since #537 (their old
  // #/ai, #/style, #/curate, #/observe hashes redirect via legacyFlowRedirect).
  if (location.hash === "#/admin/ai") return { view: "ai" };
  if (location.hash === "#/admin/style") return { view: "style" };
  if (location.hash === "#/admin/observe") return { view: "observe" };
  const cu = location.hash.match(/^#\/admin\/curate(?:\/(.+))?$/);
  if (cu) {
    return { view: "curate", templateId: safeDecode(cu[1] ?? "") || null };
  }
  // #/alignment (redesign). Must sit above the final book-code catch-all,
  // which is unanchored and would swallow "alignment" as a book.
  const al = location.hash.match(/^#\/alignment\/([A-Za-z0-9]+)\/(\d+)(?:\/(\d+))?(\/dual)?$/);
  if (al) {
    return {
      view: "translateAlign",
      book: al[1].toUpperCase(),
      chapter: parseInt(al[2], 10),
      verse: al[3] ? parseInt(al[3], 10) : 1,
      mode: al[4] ? "dual" : "single",
    };
  }
  const fv = location.hash.match(
    /^#\/verse(?:\/([A-Za-z0-9]+)(?:\/(\d+))?(?:\/(\d+))?)?$/,
  );
  if (fv) {
    return {
      view: "verse",
      book: fv[1] ? fv[1].toUpperCase() : DEFAULT_BOOK,
      chapter: fv[2] ? parseInt(fv[2], 10) : 1,
      verse: fv[3] ? parseInt(fv[3], 10) : 1,
    };
  }
  const m = location.hash.match(/^#\/?([A-Za-z0-9]+)(?:\/(\d+))?(?:\/(\d+))?/);
  if (!m) return { view: "books", book: null };
  // Optional ?twl={id} tail: open the word-links tab with that row selected.
  // The drafts jump menu and the retired #/words/{book}/{ch}/{vs} bookmarks
  // use it, since the classic editor is where word links are edited (#173).
  const tw = location.hash.match(/[?&]twl=([^&]+)/);
  return {
    view: "chapter",
    book: m[1].toUpperCase(),
    chapter: m[2] ? parseInt(m[2], 10) : 1,
    verse: m[3] ? parseInt(m[3], 10) : 1,
    twlRowId: tw ? safeDecode(tw[1]) : null,
  };
}

// Auth gate. The API requires a valid Access cookie for every write, so we
// must have one before mounting the editor — otherwise every save 401s.
//
// Boot sequence:
//   1. If the URL has ?_auth_denied=1, the OAuth callback rejected this DCS
//      account (not on the editor allowlist). Show the denied screen.
//   2. Otherwise call /api/auth/me. The HttpOnly Access cookie is sent
//      automatically; we never see the token itself. On 200 → ready; on
//      401 → fall through.
//   3. If the user explicitly signed out (SIGNED_OUT_KEY), stay in missing
//      — block the dev silent re-mint so the "Sign in with Door43" flow
//      is required after logout.
//   4. In dev mode, attempt /api/auth/dev silent mint. If 404 (disabled)
//      or any other failure → missing.
//   5. In prod, fall straight to missing.
type AuthState =
  | { kind: "loading" }
  | { kind: "ready"; me: MeResponse | null; role: Role }
  | { kind: "missing" }                            // not signed in — show "Sign in with Door43"
  | { kind: "denied"; username: string | null; orgName: string | null }    // signed in but not on editor allowlist
  | { kind: "error"; message: string };

function isSignedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

function clearSignedOutFlag() {
  try {
    localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    /* private mode */
  }
}

function useAuthGate(): [AuthState, (s: AuthState) => void] {
  const [state, setState] = useState<AuthState>(() => {
    const params = new URLSearchParams(location.search);
    // Step 1: OAuth callback rejected this account (not on the allowlist).
    if (params.get("_auth_denied")) {
      const username = params.get("u");
      const orgName = params.get("org");
      history.replaceState(null, "", location.pathname + location.hash);
      return { kind: "denied", username, orgName };
    }
    return { kind: "loading" };
  });

  // loading → /api/auth/me probe → ready/missing/denied/error. The Access
  // cookie (if any) rides automatically. A successful 200 also clears any
  // stale signed_out flag — implicit "we got back in" signal.
  useEffect(() => {
    if (state.kind !== "loading") return;
    let cancelled = false;
    fetchAuthMe()
      .then(async (me) => {
        if (cancelled) return;
        if (me && (me.role === "admin" || me.role === "editor" || me.role === "viewer")) {
          clearSignedOutFlag();
          setReadOnly(me.role === "viewer");
          setIsAdmin(me.role === "admin");
          setCurrentUserId(me.userId);
          setState({ kind: "ready", me, role: me.role });
          return;
        }
        if (me && !me.role) {
          // /api/auth/me carries no rejecting-org name; only the _auth_denied
          // OAuth redirect does (see useAuthGate initializer).
          setState({ kind: "denied", username: me.username, orgName: null });
          return;
        }
        // me === null → 401, no cookie. Decide whether to silent-mint (dev)
        // or land on the sign-in screen.
        if (isSignedOut() || !import.meta.env.DEV) {
          setState({ kind: "missing" });
          return;
        }
        try {
          const devMe = await devSignIn("dev");
          if (cancelled) return;
          if (devMe.role !== "admin" && devMe.role !== "editor" && devMe.role !== "viewer") {
            setState({ kind: "denied", username: devMe.username, orgName: null });
            return;
          }
          clearSignedOutFlag();
          setReadOnly(devMe.role === "viewer");
          setIsAdmin(devMe.role === "admin");
          setCurrentUserId(devMe.userId);
          setState({ kind: "ready", me: devMe, role: devMe.role });
        } catch (err: unknown) {
          if (cancelled) return;
          const status = (err as { status?: number })?.status;
          if (status === 404) {
            // DEV_AUTH_ENABLED=false (e.g. running prod build locally).
            setState({ kind: "missing" });
          } else {
            setState({ kind: "error", message: String(err) });
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = (err as { status?: number })?.status;
        if (status === 403) {
          setState({ kind: "denied", username: null, orgName: null });
        } else {
          setState({ kind: "error", message: String(err) });
        }
      });
    return () => { cancelled = true; };
  }, [state.kind]);

  return [state, setState];
}

export function App() {
  const { t } = useTranslation();
  // Same signal StatusIndicator shows in the classic TopBar (see there for
  // the sibling render) — surfaced here too so a tab left open in the new-UI
  // flow screens still gets nudged to reload after a deploy.
  const { updateAvailable } = useAppVersion();
  const [loc, setLoc] = useState<Location>(() => parseHash());
  // In-app Help panel. The drawer is mounted only after the first open.
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpEverOpened, setHelpEverOpened] = useState(false);
  const [helpSeq, setHelpSeq] = useState(0);
  const [helpArticle, setHelpArticle] = useState<string | undefined>(undefined);
  const helpReturnFocus = useRef<HTMLElement | null>(null);
  const openHelp = useCallback((articleId?: string, returnFocus?: HTMLElement | null) => {
    helpReturnFocus.current =
      returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setHelpArticle(articleId);
    setHelpSeq((n) => n + 1);
    setHelpEverOpened(true);
    setHelpOpen(true);
  }, []);
  const helpKey = helpRouteKey(loc);
  const helpValue = useMemo(() => ({ routeKey: helpKey, openHelp }), [helpKey, openHelp]);
  // ?_choose_ws=1: the OAuth callback matched this account to SEVERAL Door43
  // orgs with no usable history and landed the session in the first match —
  // offer a one-time picker. Persisted to sessionStorage (markChooseWsPending)
  // because the workspace-reconciliation effect below may reload the tab once
  // before the dialog is seen; the initializer runs before useAuthGate's so
  // the flag survives its own history.replaceState URL cleanup too.
  const [chooseWs, setChooseWs] = useState<boolean>(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("_choose_ws")) {
      history.replaceState(null, "", location.pathname + location.hash);
      markChooseWsPending();
      return true;
    }
    return isChooseWsPending();
  });
  const [auth, setAuth] = useAuthGate();
  const [sessionExpired, setSessionExpired] = useState(false);
  // True while the workspace reconciliation below is about to reload this tab
  // onto the server's workspace. Decided during render, like the adoption hold
  // further down: the reconcile is an effect, and child effects (plus this
  // component's earlier hooks, like useBook) run before it, so anything
  // mounted now would send its first requests claiming the stale slug and get
  // 409 workspace_mismatch (#749). The effect acts on this same value, so the
  // hold shows exactly when the effect reloads, and never after one attempt
  // (no loop). Decided once per `auth` value, NOT on every render: another
  // tab switching org rewrites the shared localStorage slug, and a re-render
  // here must not then hide a running editor behind a spinner that no reload
  // will ever lift.
  const reconcilingWorkspace = useMemo(
    () =>
      auth.kind === "ready" &&
      shouldReconcileWorkspace(auth.me?.workspace, getWorkspaceSlug(), wsReconcileTried()),
    [auth],
  );
  // useBook is hoisted here so its chapter cache survives Shell remounts
  // (which happen when the user navigates between chapters via the URL).
  // Don't initialize it until auth is ready — the BookSummary fetch is now
  // gated and would otherwise burn a 401 every reload.
  const bookHook = useBook(
    loc.view === "chapter" ? loc.book : DEFAULT_BOOK,
    auth.kind === "ready" && !reconcilingWorkspace && loc.view === "chapter",
  );

  useEffect(() => {
    const handler = () => setLoc(parseHash());
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, []);

  useEffect(() => onAuthError(() => setSessionExpired(true)), []);
  // Clear the banner once a subsequent auth attempt succeeds — a silent
  // refresh, or (in dev) the first-load silent mint that lands after the
  // initial /api/auth/me + /api/auth/refresh 401s already raised it. Both
  // fire onAuthRefreshed, so the banner no longer sticks until a manual
  // reload (issue #283).
  useEffect(() => onAuthRefreshed(() => setSessionExpired(false)), []);

  const navigate = (book: string, chapter: number, verse?: number) => {
    // Verse 1 is the default (omitted); verse 0 is the chapter-intro tile and
    // must survive the round trip or the jump lands on verse 1 instead.
    location.hash =
      verse !== undefined && verse !== 1
        ? `#/${book}/${chapter}/${verse}`
        : `#/${book}/${chapter}`;
  };

  // Remember the last scripture location so leaving preferences/articles
  // returns here instead of the default landing book. Tracks every working
  // scripture view (the same set positionFromLoc recognizes — chapter, verse,
  // notes, questions, translate*), so "back to scripture" from an opened tW/tA
  // article returns to where the user actually was — including the verse view,
  // whose visits used to be dropped, sending them back to a stale chapter (#478).
  // A fresh load straight into preferences keeps the default.
  const lastScriptureRef = useRef<{ book: string; chapter: number; verse: number }>({
    book: DEFAULT_BOOK,
    chapter: 1,
    verse: 1,
  });
  const lastScripturePos = positionFromLoc(loc);
  // Written after commit (no deps) on scripture routes only.
  useLayoutEffect(() => {
    if (lastScripturePos) lastScriptureRef.current = lastScripturePos;
  });
  const backToScripture = () => {
    const { book, chapter, verse } = lastScriptureRef.current;
    navigate(book, chapter, verse);
  };

  // The global flow bar's inline-start slot; screens portal their title row
  // into it through <FlowHeader> (#299).
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  // On a phone, the flow screen's "Start an AI run" lives in the account menu;
  // the screen registers it here (FlowAiRunAction, #481).
  const [aiRunOpen, setAiRunOpen] = useState<OpenAiRun | null>(null);
  const registerAiRun = useCallback((open: OpenAiRun | null) => setAiRunOpen(() => open), []);
  // Bumped by the unsaved-drafts toast's "Go to it" when the draft's hash is
  // already the current one (#372): the notes, questions and scripture screens
  // do not write Next/Prev into the hash, so after paging away the hash still
  // names the drafted card. Remounting the flow screen re-seeds it from the
  // hash, which lands back on the draft.
  const [goToNonce, setGoToNonce] = useState(0);
  const goToDraft = (m: DraftMeta) => {
    const hash = draftFlowHash(m);
    if (location.hash === hash) setGoToNonce((n) => n + 1);
    else location.assign(hash);
  };
  const isPhone = useLayoutBand().band === "phone";

  // Live in-session position for the Books screen's Continue card. `auth.me`
  // is fetched once at boot and never refreshed, so without this the card
  // would keep showing the *previous* session's position after the user
  // edits in this session and navigates back to #/books. Unlike
  // lastScriptureRef above (a ref, so it can't trigger a re-render), this is
  // state — BooksScreen needs to actually re-render when it changes.
  const [livePosition, setLivePosition] = useState<{ book: string; chapter: number; verse: number } | null>(null);
  // Track the same routes the server-side push does (classic chapter + the
  // redesign scripture routes), so the card updates in-session no matter which
  // UI the translator works in (#200). Adjusted during render on a loc change
  // (React's "adjust state when a prop changes" pattern); non-scripture routes
  // keep the previous value. The prev-comparison keeps this a no-op when the
  // position is unchanged.
  const [livePositionLoc, setLivePositionLoc] = useState<Location | null>(null);
  if (livePositionLoc !== loc) {
    setLivePositionLoc(loc);
    const pos = positionFromLoc(loc);
    if (pos) {
      setLivePosition((prev) =>
        prev && prev.book === pos.book && prev.chapter === pos.chapter && prev.verse === pos.verse
          ? prev
          : pos,
      );
    }
  }

  // Workspace reconciliation. The server's be_ws cookie is the source of
  // truth for which org's D1 database we're talking to; localStorage is just
  // the client's mirror, and the outbox's IndexedDB name is derived from it
  // (see sync/outbox.ts). If they disagree — e.g. localStorage predates this
  // feature, or was left over from a different session on this device — pull
  // the server's value into localStorage and reload ONCE so the outbox opens
  // under the correct name from a cold start. Absent `me.workspace` means an
  // older cached /api/auth/me response; do nothing.
  useEffect(() => {
    if (auth.kind !== "ready") return;
    const serverWs = auth.me?.workspace;
    if (serverWs === undefined) return;
    if (serverWs === getWorkspaceSlug()) {
      // Slug confirmed. Legacy adoption for a fallback workspace runs in the
      // adoption hold below, before any editor renders (#502).
      try { sessionStorage.removeItem(WS_RECONCILED_KEY); } catch { /* private mode */ }
      return;
    }
    // Only when the render-time hold is up (already reloaded once this
    // session otherwise: don't loop).
    if (!reconcilingWorkspace) return;
    setWorkspaceSlug(serverWs);
    try { sessionStorage.setItem(WS_RECONCILED_KEY, "1"); } catch { /* private mode */ }
    location.reload();
  }, [auth, reconcilingWorkspace]);

  // Debounced push of the current location to the server so the next sign-in
  // on a different device / after a logout can land back here. Records from the
  // classic chapter view AND the redesign routes (#/scripture, #/alignment,
  // #/notes, #/questions — see positionFromLoc); the package hub and
  // non-scripture views map to null and leave the stored position untouched (#200).
  useEffect(() => {
    if (auth.kind !== "ready" || reconcilingWorkspace) return;
    const pos = positionFromLoc(loc);
    if (!pos) return;
    const { book, chapter, verse } = pos;
    const t = setTimeout(() => {
      void updateLastLocation(book, chapter, verse);
    }, 1500);
    return () => clearTimeout(t);
  }, [auth.kind, reconcilingWorkspace, loc]);

  // Must run before any of the early returns below — otherwise the hook is
  // conditionally invoked across renders (loading → ready calls one extra
  // hook), which violates Rules of Hooks. The hook itself no-ops while
  // auth is not "ready".
  // Off while the workspace reconcile reloads (#749): its fetch would claim the
  // stale slug.
  const { alerts, dismiss } = useAlerts(auth.kind === "ready" && !reconcilingWorkspace);

  // Legacy adoption hold (#502, sync/adoptionGate.ts). When /api/auth/me
  // confirms a NAMED fallback slug, records older builds left under the
  // legacy database name are moved in before any editor mounts, because
  // editors read their draft only once, at mount. Decided during render (an
  // effect would run after the editors' own mount effects). Bounded: past
  // ADOPTION_WAIT_MS adoption is skipped for this boot and the hold lifts.
  // Every other boot (slug "default", a non-fallback org) never holds.
  const [adoptionSettled, setAdoptionSettled] = useState(false);
  const holdForAdoption =
    !adoptionSettled &&
    auth.kind === "ready" &&
    needsAdoptionGate(auth.me, getWorkspaceSlug()) &&
    !nothingToAdopt();
  useEffect(() => {
    if (!holdForAdoption) return;
    void adoptBeforeEditors(getWorkspaceSlug()).then(() => setAdoptionSettled(true));
  }, [holdForAdoption]);

  useEffect(() => {
    setPipelineUser(auth.kind === "ready" ? auth.me?.userId ?? null : null);
  }, [auth]);

  if (auth.kind === "loading" || holdForAdoption || reconcilingWorkspace) {
    return (
      // 100dvh with a 100vh fallback — see the height comment on the main Shell
      // Box further down; plain 100vh sits under mobile browsers' URL bar.
      <Stack
        alignItems="center"
        justifyContent="center"
        sx={{ height: "100vh", "@supports (height: 100dvh)": { height: "100dvh" } }}
        spacing={2}
      >
        <CircularProgress />
        <Typography variant="body2" color="text.secondary">{t("appShell.auth.signingIn")}</Typography>
      </Stack>
    );
  }
  if (auth.kind === "missing") {
    // After an explicit logout (signed_out flag set) we surface a "queued
    // edits are safe" reassurance line. First-time visitors with no token
    // see the bare "Sign in to continue" screen instead — they have no
    // queued edits to worry about.
    const wasSignedOut = isSignedOut();
    const devSignInClick = () => {
      clearSignedOutFlag();
      setAuth({ kind: "loading" });
    };
    return (
      <Stack
        alignItems="center"
        justifyContent="center"
        sx={{ height: "100vh", "@supports (height: 100dvh)": { height: "100dvh" } }}
        spacing={2}
      >
        <Typography variant="h6">
          {wasSignedOut ? t("appShell.auth.signedOutTitle") : t("appShell.auth.signInToContinue")}
        </Typography>
        {wasSignedOut && (
          <Typography variant="body2" color="text.secondary">
            {t("appShell.auth.queuedEditsSafe")}
          </Typography>
        )}
        <Button variant="contained" href="/api/auth/dcs/start" size="large">
          {t("appShell.auth.signInWithDoor43")}
        </Button>
        {import.meta.env.DEV && (
          <Button variant="text" size="small" onClick={devSignInClick}>
            {t("appShell.auth.signInDev")}
          </Button>
        )}
      </Stack>
    );
  }
  if (auth.kind === "denied") {
    return (
      <Stack
        alignItems="center"
        justifyContent="center"
        sx={{ height: "100vh", "@supports (height: 100dvh)": { height: "100dvh" }, px: 4 }}
        spacing={2}
      >
        <Typography variant="h6">{t("appShell.auth.notAuthorizedTitle")}</Typography>
        <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ maxWidth: 480 }}>
          {auth.orgName
            ? auth.username
              ? t("appShell.auth.notAllowlistedNamedOrg", { username: auth.username, org: auth.orgName })
              : t("appShell.auth.notAllowlistedOrg", { org: auth.orgName })
            : auth.username
              ? t("appShell.auth.notAllowlistedNamed", { username: auth.username })
              : t("appShell.auth.notAllowlisted")}
          {" "}{t("appShell.auth.askAdmin")}
        </Typography>
        <Button
          variant="outlined"
          onClick={() => {
            // Server-side: clear cookies via logout, then start the OAuth
            // dance. The user still has to sign out of DCS separately to
            // actually switch accounts (DCS session cookie is sticky).
            void authLogout().finally(() => {
              location.href = "/api/auth/dcs/start";
            });
          }}
          size="small"
        >
          {t("appShell.auth.signInDifferentAccount")}
        </Button>
      </Stack>
    );
  }
  if (auth.kind === "error") {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="error">{t("appShell.auth.authFailed", { message: auth.message })}</Alert>
      </Box>
    );
  }

  const handleSignOut = async () => {
    // Server-side cleanup clears all three session cookies, revokes the
    // session row, and best-effort revokes the DCS access token. Set the
    // local UX flag so the next boot doesn't silent-mint in dev.
    await authLogout();
    // No reload follows, so the next user on this browser must not have
    // their prefs drafts stamped with this user's id (#913 review C2).
    setCurrentUserId(null);
    try {
      localStorage.setItem(SIGNED_OUT_KEY, "1");
    } catch {
      /* private mode */
    }
    // Strip the URL hash too: leaving #/JON/3 around would confuse the next
    // boot into thinking the user requested a specific verse. Mirror that
    // into React state (replaceState doesn't fire hashchange) so the next
    // sign-in lands on the default Books screen instead of a stale deep link.
    history.replaceState(null, "", location.pathname);
    setLoc({ view: "books", book: null });
    setAuth({ kind: "missing" });
  };

  const handleSessionExpired = () => {
    // Cookies are still set but the Access token expired and refresh failed
    // (e.g. session revoked). Send the user through OAuth in both dev and
    // prod — there's no silent recovery from this state.
    location.href = "/api/auth/dcs/start";
  };

  const isViewer = auth.kind === "ready" && auth.role === "viewer";

  return (
    <HelpContext.Provider value={helpValue}>
    <Box
      sx={{
        // 100dvh with a 100vh fallback — plain 100vh includes mobile browsers'
        // retractable URL bar, so the bottom of the app sits under it.
        height: "100vh",
        "@supports (height: 100dvh)": { height: "100dvh" },
        display: "flex",
        flexDirection: "column",
      }}
    >
      <LocalizationInspector />
      {alerts.length > 0 && (
        // Float the alert stack so it doesn't push Shell down — the outer
        // flex column's children can't actually shrink (Shell's internal
        // box rejects flex:1 minHeight:0 sizing), and any added in-flow
        // height makes <html> scroll the banner above the viewport.
        // Fixed positioning keeps the banner visible regardless of scroll
        // state and accepts the tradeoff of obscuring the top 44px of the
        // TopBar — appropriate UX for a "Benjamin fix this" alert.
        <Box
          sx={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            zIndex: (theme) => theme.zIndex.appBar + 2,
          }}
        >
          {alerts.map((a) => (
            <Alert
              key={a.id}
              severity={a.severity}
              variant="filled"
              onClose={() => void dismiss(a.id)}
              sx={{ borderRadius: 0, py: 0.5 }}
            >
              {a.message}
              {/* Scheme check: linkUrl is server-authored, but React doesn't
                  block javascript: hrefs — only render a link for https. */}
              {a.linkUrl && /^https:\/\//.test(a.linkUrl) && (
                <>
                  {" — "}
                  <Link
                    href={a.linkUrl}
                    target="_blank"
                    rel="noopener"
                    color="inherit"
                    underline="always"
                  >
                    {t("appShell.alerts.viewRun")}
                  </Link>
                </>
              )}
            </Alert>
          ))}
        </Box>
      )}
      {isViewer && (
        <Alert severity="info" variant="filled" sx={{ borderRadius: 0, py: 0.5 }}>
          {/* Split around the org name so it can stay bold: the org is a brand
              name and is never translated, while the surrounding sentence is. */}
          {t("appShell.viewer.readOnlyBannerBefore")}
          <strong>{VIEWER_ORG}</strong>
          {t("appShell.viewer.readOnlyBannerAfter")}
        </Alert>
      )}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        {loc.view === "preferences" ? (
          <PreferencesWorkspace
            section={loc.section}
            role={auth.role}
            onBack={backToScripture}
            onNavigate={(s) => {
              location.hash = `#/preferences/${s}`;
            }}
          />
        ) : loc.view === "article" ? (
          // The article workspace keeps the app's top bar so navigating here
          // doesn't drop the user out of the shell chrome (status, More,
          // account, theme/font/language). Book navigation is switched off —
          // an article has no book/chapter. The bar is fed the last scripture
          // position so "back" targets and status scope stay coherent; the
          // chapter-scoped controls Shell owns (AI pipeline menu, layout
          // switcher, export, verse-list toggle, lint counts) are simply not
          // passed, so each hides itself.
          <Stack sx={{ height: "100%", minHeight: 0 }}>
            {/* eslint-disable react-hooks/refs -- deliberate render-time read: article routes never write lastScriptureRef, so this is the position the last committed scripture route left. It stays a ref so remembering a position never re-renders App. */}
            <TopBar
              showNavigation={false}
              book={lastScriptureRef.current.book}
              chapter={lastScriptureRef.current.chapter}
              verse={lastScriptureRef.current.verse}
              onNavigate={navigate}
              username={auth.kind === "ready" ? auth.me?.username ?? null : null}
              onLogout={handleSignOut}
            />
            {/* eslint-enable react-hooks/refs */}
            <Box sx={{ flex: 1, minHeight: 0 }}>
              <ArticleWorkspace
                resource={loc.resource}
                articleId={loc.articleId}
                onBack={backToScripture}
                onNavigate={(r, a) => {
                  // Empty articleId (e.g. switching resource with nothing selected)
                  // must not emit a trailing slash — `#/articles/ta/` fails the
                  // article regex and misparses as a chapter.
                  location.hash = a ? `#/articles/${r}/${encodeURIComponent(a)}` : `#/articles/${r}`;
                }}
              />
            </Box>
          </Stack>
        ) : loc.view === "templates" ? (
          <TemplateWorkspace
            templateId={loc.templateId}
            onBack={backToScripture}
            onNavigate={(id) => {
              location.hash = id ? `#/templates/${encodeURIComponent(id)}` : `#/templates`;
            }}
          />
        ) : loc.view === "review" ? (
          <ReviewQueue
            book={loc.book}
            chapter={loc.chapter}
            onNavigate={navigate}
            username={auth.kind === "ready" ? auth.me?.username ?? null : null}
            onLogout={handleSignOut}
          />
        ) : loc.view === "ai" ||
          loc.view === "style" ||
          loc.view === "curate" ||
          loc.view === "books" ||
          loc.view === "observe" ||
          loc.view === "notes" ||
          loc.view === "questions" ||
          loc.view === "package" ||
          loc.view === "translateWords" ||
          loc.view === "translateScripture" ||
          loc.view === "translateAlign" ||
          loc.view === "admin" ||
          loc.view === "verse" ? (
          // The new-UI flow screens replaced the classic Shell/TopBar, which
          // carried the org (workspace) switcher, the UI-language switcher, the
          // account menu (identity, dark mode, reading text size, sign out), and
          // the global sync/pipeline status (queue, conflicts, failed-op discard,
          // AI-pipeline progress). Re-mount all of it here, once, as a slim
          // global chrome strip above every flow screen — so changing org or
          // interface language, signing out, or seeing/discarding a stuck save no
          // longer means dropping back into classic mode (#212). The org switcher
          // sits inside AccountMenu (it is account-scoped, and keeping it out of
          // the strip leaves the Team screen's own expanded switcher as the only
          // org control visible there — #209). SyncStatusBar/PipelineStatusBar
          // render nothing when there is no queued/failed op or pipeline job (own
          // null-render guards), so the strip stays empty-quiet on the common
          // case. justify-end keeps the controls on the inline-end corner in both
          // LTR and RTL.
          //
          // The unsaved-drafts reminder (UnsavedToasts) mounts here in its
          // flows form (#372): instead of classic's in-place Save, which needs
          // a loaded chapter's verse cache most flow views lack, each toast has
          // "Go to it", which opens the editor holding the draft. A draft whose
          // own editor is showing stays quiet (sync/draftEditors.ts).
          //
          // One row, not two (#299): the screen's own title row portals into the
          // inline-start slot through <FlowHeader>, beside these controls.
          <FlowHeaderSlotContext.Provider value={headerSlot}>
          <FlowAccountAiRunContext.Provider value={registerAiRun}>
          <Stack sx={{ height: "100%", minHeight: 0 }}>
            <Stack
              direction="row"
              alignItems="center"
              sx={{
                flex: "none",
                minHeight: 44,
                borderBlockEnd: "1px solid",
                borderColor: "divider",
                bgcolor: "background.paper",
              }}
            >
              {/* The controls now share the row with the screen title, so on a
                  phone the title and subtitle truncate instead of wrapping one
                  word per line. The work screens swap in a short passage
                  reference there so it stays whole (PHONE_TITLE_SX, #517), and
                  the controls' padding tightens to leave the row more room.
                  overflow: hidden is the last resort for a toolbar too wide for
                  even the shrunken row (the update chip on a phone): the row
                  is cut off at the slot's edge instead of painting under the
                  toolbar, where its buttons could not be clicked anyway. */}
              <Box
                ref={setHeaderSlot}
                sx={{
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  "& h1, & h1 + p": { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
                }}
              />
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="flex-end"
              spacing={0.5}
              role="toolbar"
              aria-label={t("topbar.chromeStrip.ariaLabel")}
              sx={{ flex: "none", paddingInline: isPhone ? 0.75 : 1.5, paddingBlock: 0.5 }}
            >
              {/* On a phone the update prompt is a small orange refresh
                  button with its name as label and tooltip (#522): the
                  full-text chip alone took ~330px of a 360px bar. */}
              {updateAvailable && isPhone && (
                <Tooltip
                  title={
                    <Stack spacing={0.25}>
                      <Typography variant="caption" sx={{ fontWeight: 600 }}>
                        {t("sync.updateAvailable")}
                      </Typography>
                      <Typography variant="caption">{t("sync.updateAvailableTooltip")}</Typography>
                    </Stack>
                  }
                >
                  <IconButton
                    size="small"
                    aria-label={t("sync.updateAvailable")}
                    onClick={() => window.location.reload()}
                    sx={{ color: "#E59D33", border: "1px solid #E59D33", padding: "3px" }}
                  >
                    <RefreshIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              )}
              {updateAvailable && !isPhone && (
                <Tooltip title={t("sync.updateAvailableTooltip")}>
                  <Chip
                    size="small"
                    icon={<RefreshIcon sx={{ fontSize: 16 }} />}
                    label={t("sync.updateAvailable")}
                    onClick={() => window.location.reload()}
                    sx={{
                      color: "#E59D33",
                      borderColor: "#E59D33",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                    variant="outlined"
                  />
                </Tooltip>
              )}
              <SyncStatusBar onNavigate={navigate} flowRouting compact={isPhone} />
              <UnsavedToasts onGoTo={goToDraft} />
              <PipelineStatusBar />
              {/* Phones: Help is in the account menu; a button here truncated screen titles at 360px. */}
              {!isPhone && <HelpButton />}
              <AccountMenu
                onOpenHelp={isPhone ? (el) => openHelp(undefined, el) : undefined}
                username={auth.kind === "ready" ? auth.me?.username ?? null : null}
                onLogout={handleSignOut}
                isAdmin={auth.kind === "ready" && auth.role === "admin"}
                onStartAiRun={aiRunOpen ?? undefined}
                onOpenClassic={async () => {
                  // Candidates in order: the book on screen (its chapter and
                  // verse when known; classic has no chapter 0, so intros open
                  // chapter 1) — except on the Books screen, whose selected
                  // book may not be imported — then where the user last was.
                  // Only an imported book opens a usable editor, and the last
                  // position is per-user, not per-workspace (#255), so check
                  // the workspace's book list; fall back to its first imported
                  // book, or the Books screen when nothing is imported. If the
                  // list can't load, trust the first candidate.
                  const candidates: { book: string; chapter: number; verse: number }[] = [];
                  if ("book" in loc && loc.book && loc.view !== "books") {
                    candidates.push({
                      book: loc.book,
                      chapter: ("chapter" in loc && loc.chapter) || 1,
                      verse: ("verse" in loc ? loc.verse : null) ?? 1,
                    });
                  }
                  const last =
                    livePosition ??
                    (auth.kind === "ready" && auth.me?.lastBook && auth.me.lastChapter != null && auth.me.lastVerse != null
                      ? { book: auth.me.lastBook, chapter: auth.me.lastChapter, verse: auth.me.lastVerse }
                      : null);
                  if (last) candidates.push(last);
                  let target = candidates[0] ?? { book: "OBA", chapter: 1, verse: 1 };
                  try {
                    const { books } = await api.getBooks();
                    const imported = new Set(books.map((b) => b.book));
                    const hit = candidates.find((c) => imported.has(c.book));
                    if (hit) target = hit;
                    else if (books.length > 0) target = { book: books[0].book, chapter: 1, verse: 1 };
                    else {
                      // Nothing imported: classic has nothing to open, so send
                      // the user to the Books screen to bring one in.
                      location.hash = "#/books";
                      return;
                    }
                  } catch {
                    // Offline or a failed read: keep the optimistic target, the
                    // same trust the Books screen gave the last position before
                    // its list loaded.
                  }
                  navigate(target.book, target.chapter, target.verse);
                }}
              />
            </Stack>
            </Stack>
            <Box key={goToNonce} sx={{ flex: 1, minHeight: 0 }}>
          <Suspense
            fallback={
              <Stack alignItems="center" justifyContent="center" sx={{ height: "100%" }}>
                <CircularProgress />
              </Stack>
            }
          >
            {loc.view === "ai" ? (
              <AiScreen role={auth.role} me={auth.me} onNavigate={navigate} />
            ) : loc.view === "style" ? (
              <StyleScreen role={auth.role} me={auth.me} onNavigate={navigate} />
            ) : loc.view === "curate" ? (
              <CurateScreen role={auth.role} me={auth.me} onNavigate={navigate} templateId={loc.templateId} />
            ) : loc.view === "books" ? (
              <BooksScreen
                role={auth.role}
                me={auth.me}
                onNavigate={navigate}
                book={loc.book}
                lastPosition={
                  livePosition ??
                  (auth.me?.lastBook && auth.me.lastChapter != null && auth.me.lastVerse != null
                    ? { book: auth.me.lastBook, chapter: auth.me.lastChapter, verse: auth.me.lastVerse }
                    : null)
                }
              />
            ) : loc.view === "observe" ? (
              <ObserveScreen role={auth.role} me={auth.me} onNavigate={navigate} />
            ) : loc.view === "notes" ? (
              <TranslateNotesScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} chapter={loc.chapter} verse={loc.verse ?? undefined} rowId={loc.rowId ?? undefined} />
            ) : loc.view === "questions" ? (
              <TranslateQuestionsScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} chapter={loc.chapter} verse={loc.verse ?? undefined} rowId={loc.rowId ?? undefined} />
            ) : loc.view === "package" ? (
              <PackageHubScreen
                role={auth.role}
                me={auth.me}
                onNavigate={navigate}
                book={loc.book}
                lastPosition={
                  livePosition ??
                  (auth.me?.lastBook && auth.me.lastChapter != null && auth.me.lastVerse != null
                    ? { book: auth.me.lastBook, chapter: auth.me.lastChapter, verse: auth.me.lastVerse }
                    : null)
                }
              />
            ) : loc.view === "translateWords" ? (
              <TranslateWordsScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} />
            ) : loc.view === "translateScripture" ? (
              <TranslateScriptureScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} chapter={loc.chapter} verse={loc.verse ?? undefined} />
            ) : loc.view === "translateAlign" ? (
              <TranslateAlignScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} chapter={loc.chapter} verse={loc.verse} mode={loc.mode} />
            ) : loc.view === "admin" ? (
              loc.section === "team" ? (
                <AdminTeamScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : loc.section === "setup" ? (
                <AdminSetupScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : loc.section === "workflow" ? (
                <AdminWorkflowScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : loc.section === "review" ? (
                <AdminReviewStateScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : loc.section === "scorecard" ? (
                <AdminDraftScorecardScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : loc.section === "suggestions" ? (
                <AdminSuggestionInboxScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              ) : (
                <AdminProgressScreen role={auth.role} me={auth.me} onNavigate={navigate} />
              )
            ) : (
              <VerseScreen role={auth.role} me={auth.me} onNavigate={navigate} book={loc.book} chapter={loc.chapter} verse={loc.verse} />
            )}
          </Suspense>
            </Box>
          </Stack>
          </FlowAccountAiRunContext.Provider>
          </FlowHeaderSlotContext.Provider>
        ) : (
          <Shell
            key={loc.book}
            book={loc.book}
            chapter={loc.chapter}
            initialVerse={loc.verse}
            initialWordId={loc.twlRowId ?? null}
            onNavigate={navigate}
            bookHook={bookHook}
            onLogout={handleSignOut}
            meUserId={auth.kind === "ready" ? auth.me?.userId ?? null : null}
            meUsername={auth.kind === "ready" ? auth.me?.username ?? null : null}
          />
        )}
      </Box>
      <Snackbar
        open={sessionExpired}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert
          severity="warning"
          variant="filled"
          action={
            <Button color="inherit" size="small" onClick={handleSessionExpired}>
              {t("appShell.session.signIn")}
            </Button>
          }
        >
          {t("appShell.session.expired")}
        </Alert>
      </Snackbar>
      {chooseWs && <WorkspaceChoiceDialog onClose={() => setChooseWs(false)} />}
      {helpEverOpened && (
        <Suspense
          fallback={<CircularProgress size={20} aria-hidden sx={{ position: "fixed", top: 12, insetInlineEnd: 12, zIndex: (th) => th.zIndex.modal + 1 }} />}
        >
          <HelpDrawer
            open={helpOpen}
            openSeq={helpSeq}
            routeKey={helpKey}
            initialArticle={helpArticle}
            onClose={() => setHelpOpen(false)}
            onClosed={() => {
              const el = helpReturnFocus.current;
              if (el?.isConnected) el.focus();
            }}
          />
        </Suspense>
      )}
    </Box>
    </HelpContext.Provider>
  );
}
