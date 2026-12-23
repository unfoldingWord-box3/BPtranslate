# CLAUDE.md

> **The only live deployment is the dev Worker `bptranslate-dev`**, at `https://bptranslate-dev.unfoldingword.workers.dev` (Cloudflare Workers, unfoldingWord account). The prod Worker `bptranslate` is **parked and has never been deployed** ([migration runbook, step 8a](docs/cloudflare-migration-2026-09.md#8a-scope-correction-we-are-moving-the-dev-tier-not-production)); `https://bptranslate.unfoldingword.workers.dev` returns 404 (checked 2026-10-29). The default env in `api/wrangler.toml` is named `bptranslate-dev` with **the daily context-export cron and the 5-minute pipeline poller** (no nightly export), so a plain `wrangler deploy` ships to that dev Worker; prod (worker name `bptranslate`, crons registered) is defined under `[env.production.*]` for when the prod tier is set up. To work on the live app, run `--remote` D1, `wrangler secret`, and `wrangler tail` commands from `api/` **without** `--env production`, with `CLOUDFLARE_ACCOUNT_ID` set (see the multi-account note under Deploy), for example `npx wrangler secret put BT_API_TOKEN`. D1 commands pick the database by name, so name the dev databases (`bptranslate_dev`, `bptranslate_mltest_dev`); `bptranslate` is the prod database with or without the flag. Because `bptranslate-dev` is the live app, a flagless `wrangler deploy` changes the live app's code and a flagless `--remote` D1 write changes its data, so treat them as production actions. For logs use `npx wrangler tail` from `api/`, not `npm run tail`, which runs `wrangler tail --env production` against the parked Worker. Don't use `--env production` commands: the prod Worker does not exist, but the prod D1 database `bptranslate` does, so `--remote --env production` D1 commands write to a real database, and `npm run deploy` applies migrations to that database and then runs `wrangler deploy --env production`, which would create the parked prod Worker.

> **Renamed off the shared bible-editor footprint on 2026-09-16 (issue #444).** Every Cloudflare resource this app uses was byte-identical to upstream `unfoldingWord/bible-editor` — same worker, same D1, same R2, same Workflow — so a deploy from either repo landed on the same worker. `api/wrangler.toml` now names its own set under the `bptranslate` prefix, still on the unfoldingWord account. This app's live data is now in the new dev resources: the BSOJ workspace on `bptranslate-dev` (database `bptranslate_dev`) holds real working data (a live AI run on LUK 18 on 2026-11-18, #940; live Instructions updated on 2026-11-30, #952). Nobody has checked whether every row of the old dev database was copied. Don't touch the old `bible-editor-*` resources: `bible-editor-api` and its database `bible_editor` are upstream's own live app, and the old dev worker `bible-editor-api-dev` must not be used for this app. The prod tier (`bptranslate`) is parked. The migration steps and scope are in [`docs/cloudflare-migration-2026-09.md`](docs/cloudflare-migration-2026-09.md) (steps 8a and 8b).
>
> **Dev D1 database separated.** `bptranslate_dev` (ID: `c4ae5e6d-6fb4-4ffc-a82a-008e793c691c`) is the live app's main database (the default env's `DB` binding); the per-org dev DB is `bptranslate_mltest_dev` (ID: `5c09dc0f-7bb4-4177-a167-3ffe17944866`). The production ID (`247c4a41-eaf4-4d49-bce2-68f4d1bbe00e`, database `bptranslate`) is bound only under `[env.production.*]`, so a flagless `wrangler deploy` never binds it, but a `wrangler d1 ... --remote` command that names `bptranslate` reaches it with or without the flag. `wrangler dev` (local) remains unchanged — it uses a local SQLite file and never touches remote.

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Agent orchestration — default pattern

**The main conversing session is the orchestrator.** This is a large codebase; keep the main thread lean (target <200k tokens, never exceed 400k). Default to subagents for anything that isn't a trivial one-liner:

- **Exploration / research** — any question that takes more than 2–3 grep/read calls → `Explore` or `general-purpose` Agent.
- **Implementation** — spawn a worktree Agent for non-trivial edits so the main thread doesn't accumulate file content.
- **Parallel work** — fire independent tasks (e.g. read STATE.md + read docs/plan.md) simultaneously as multiple Agent calls in one message.
- **Verification** — delegate browser smoke-test and build runs to an Agent.
- **When NOT to subagent:** single-file edits already identified, direct answers to "what does this variable do", or trivial grep lookups you can do in one tool call.

Rule of thumb: if you'd open more than two files or run more than two bash commands to complete it, delegate it.

## Context

- Tactical 7-month replacement for gatewayEdit + tcCreate. Read [`docs/plan.md`](docs/plan.md) and [`docs/handoff.md`](docs/handoff.md) before non-trivial work. If a wave-specific handoff exists (e.g. [`docs/wave-2-handoff.md`](docs/wave-2-handoff.md)), read that first.
- We borrow a lot of code from `../tcc-ge-dcs` — look there for help/inspiration.
- We are intentionally rethinking the backend to remove DCS from the loop except for once daily.
- Volta-pinned: Node 24.21.0, npm 11.19.0. npm workspaces (`api/`, `web/`).

## Session state — read first, update last

State is split across two places, and the split is load-bearing. **The agent forgets between sessions; these files do not.**

[`STATE.md`](STATE.md) holds only what the project **is**: what's blocked on a human (**Escalated**), the durable lessons that aren't in the code (**Lessons learned**), and standing goals. `.claude/state/<worktree-name>.md` holds in-flight status for one worktree — one small file, deleted when its PR merges.

- **At the start of non-trivial work:** read `STATE.md`, plus `.claude/state/<this-worktree>.md` if it exists. It complements the standing spec (this file + `docs/plan.md`): state says where the work is, the spec says where it's going.
- **`STATE.md` must not contain a session log.** No "Last run", no "Completed", no "In progress" — those sections were removed on 2026-07-20 because every parallel worktree wrote them at the same anchor line, so the file conflicted on essentially every merge (the log had reached ~1,780 of 1,866 lines). Read `STATE.md`'s own header before editing it; it states the rule authoritatively.
- **Before you finish:** what just happened goes in **the commit message and the PR description** — written once per branch, structurally incapable of conflicting. Anything still mid-flight goes in `.claude/state/<worktree-name>.md`. Only two things go in `STATE.md`: a new human blocker under **Escalated**, or a durable cross-session fact under **Lessons learned** (there, not in chat).
- **Never commit a `STATE.md`-only change to main.** A note *about* a PR belongs in that PR's thread; a code-free commit to a shared file makes every open branch stale.
- **Delete `.claude/state/<worktree-name>.md` in the same PR that merges its work**, not as a follow-up. This keeps getting skipped in practice — main has repeatedly accumulated a dozen-plus stale files whose branches (and often whose PRs) were long gone, one swept in #176 — so treat the deletion as part of the PR's own diff, not an afterthought for someone else to notice later.
- **Parallel worktrees:** separate `.claude/state/` files never collide. A conflict that does survive in `STATE.md` is now meaningful — two sessions learned contradictory things, and that's worth stopping for. The canonical copy lives on `main`; rebase before relying on it, and don't delete other branches' entries.

## Before planning, and again before executing

Multiple worktrees may be active in parallel. Twice — once before writing the plan, and again immediately after the plan is approved and before any edits — run:

```sh
git fetch origin main && git log --oneline HEAD..origin/main
```

Surface any commits the worktree is behind by, plus whether they touch files this plan will modify. Don't silently base a plan on a stale tree, and don't start executing without re-checking — main may have advanced between writing the plan and the user approving it (other worktrees may have landed work during the approval window).

## Pull requests

Before creating or pushing to a PR, run:

```sh
gh pr view --json state,mergedAt 2>/dev/null
```

If the PR for the current branch was already merged, **do not push to the same branch**. Rebase onto main, create a new branch, and open a fresh PR. This happens regularly: a PR is merged, the user tests on local main, requests a tweak, and a new PR is needed for the follow-up change.

**This checkout has exactly one git remote: `origin` = `unfoldingWord-box3/BPtranslate`.** (The repo moved there from `deferredreward/bible-editor-multilingual` on 2026-09-16; old URLs redirect.) It is still a GitHub **fork** of `unfoldingWord/bible-editor`, and stays one deliberately — detaching the fork network would drop every issue and PR. Upstream is a **read-only source we cherry-pick from; it must never receive a PR from this repo.** Because the fork relationship still exists, `gh pr create` / `gh pr view` / `gh pr close` / `gh issue *` without an explicit `--repo` can resolve against the parent and open or act on something in the wrong repo.

**Pass `--repo unfoldingWord-box3/BPtranslate` explicitly on every `gh pr *` and `gh issue *` command.** If you need to check what `gh` would otherwise pick, run `gh repo view --json nameWithOwner` first — don't assume its default matches where the branch was pushed. Never accept a PR URL under `github.com/unfoldingWord/bible-editor` for this workspace.

There is **no `upstream` git remote**, and don't add a push-capable one. Upstream syncs fetch the URL directly — `git fetch https://github.com/unfoldingWord/bible-editor main` — then cherry-pick; see `docs/upstream-sync-*.md` for the triage pattern and the running record.

## Committing

Commit messages with a body: pass repeated `-m` flags (`git commit -m "subject" -m "body para" -m "Co-Authored-By: …"`). Do **not** use PowerShell here-string syntax (`@'…'@`) for the message — these git commands run through the **Bash** tool, where `@'…'@` is not heredoc and leaks a literal `@` into the subject line.

## Common commands

Run from repo root:

```sh
npm install
npm run dev          # parallel: wrangler (api, :8787) + vite (web, :5173 with /api proxy)
npm run typecheck    # tsc --noEmit across both workspaces + the Playwright specs (tests/tsconfig.json)
npm run build        # api typecheck + web vite build → web/dist
# npm run deploy     # PARKED prod tier, do not run: migrates the prod D1, then deploys the prod Worker (see Deploy)

npm run test:e2e     # Playwright concurrency suite (auto-starts dev server)
npm run test:e2e:ui  # same, with Playwright UI

# single Playwright test
npx playwright test tests/concurrency/s2-same-verse.spec.ts -g "<grep>"
```

API-only operations (from `api/`):

```sh
npx wrangler d1 migrations apply bptranslate_dev --local                    # apply migrations locally
# npx wrangler d1 migrations apply bptranslate --remote --env production    # PARKED prod tier, do not run: writes to the real prod D1
npx wrangler d1 execute bptranslate_dev --local --file=../scripts/out/import-ZEC.sql
npx wrangler tail                                                            # live API logs (bptranslate-dev); not `npm run tail`, which targets the parked prod Worker
```

Web-only:

```sh
npm --workspace web run test    # strip-types runner: alignment, morph, replace, sourceOccurrences suites
```

Importing books / lexicon (from repo root):

```sh
node scripts/import-book.mjs ZEC      # generates scripts/out/import-ZEC.sql
node scripts/import-lexicon.mjs       # UHAL + UGL → scripts/out/import-lexicon.sql
```

**Never create scratch/test directories at the drive root.** No `C:\bem-verify`, no `C:\tmp-*`, no `--persist-to "C:/anything"`. The whole repo was relocated to the short path `C:\GH\BEM\repo` precisely so that a worktree under `.claude/worktrees/<name>` still fits inside Windows' `MAX_PATH` — so `wrangler dev` / `d1 ... --local` need no escape hatch and can use their default in-worktree `.wrangler/state`. If a run genuinely needs a `--persist-to`, point it inside the worktree (e.g. `--persist-to ".wrangler/verify"`), and pass the same value to **every** command in the sequence (migrate AND seed AND dev) or the seed lands in a different SQLite file and looks silently empty. Anything truly throwaway goes in the session scratchpad directory, never on `C:\`.

Fresh git worktree: run `scripts/worktree-init.ps1` (Windows) or `scripts/worktree-init.sh` (Linux — Ubuntu has no `pwsh`) from the worktree root. Both copy `api/.dev.vars` from main, run a real (cache-fast) `npm install`, build `web/dist` (else `wrangler dev`'s `[assets]` aborts and `npm run dev` fails), and apply the local D1 migrations (else `POST /api/auth/dev` 500s with `no such table: users`); each step is idempotent and skips itself when its output already exists. The `.sh` also rebuilds graft's index when this is a graft-wired checkout (best-effort). **Teardown: always use `scripts/worktree-cleanup.ps1` (dry-run by default; `-Remove '<path>'` to delete one). Never `rm -rf` / `Remove-Item -Recurse` a worktree by hand.** The init script no longer junctions `node_modules` from main: junctions were a Windows footgun — a recursive delete of a worktree followed the junction and wiped main's `node_modules` and (via npm's `@bible-editor` workspace links) main's `web/`+`api/` source. `worktree-cleanup.ps1` safely unlinks any leftover junctions (link only, never the target) before deleting.

**There is no overnight cleanup task for this repo, despite what this file used to claim.** A definition sat in `~/.claude/scheduled-tasks/bible-editor-worktree-cleanup/` from 2026-07-20 but was never registered anywhere, and could not have worked regardless: Claude Code routines are *cloud* agents with no access to this machine's disk. Nothing was ever auto-removed, which is why worktrees accumulated here. A real, local Windows Scheduled Task now runs `C:\GH\dotfiles\windows\Sweep-Worktrees.ps1` daily and writes a **report-only** classification to `~/.claude/perf/worktree-report.txt` — it removes nothing. Read the report and remove deliberately.

`scripts/worktree-cleanup.ps1` and `scripts/worktrees.ps1` are thin forwarders — the real implementations live once in `C:\GH\dotfiles\windows\` and take `-RepoPath`, so every repo on the machine shares one copy. This repo's copy had drifted and was the *stale* side, missing dubious-ownership handling, per-worktree try/catch, and the orphan ownership guard. The drift also hid a bug in which a **failed** `git status` was read as a clean working tree, so a worktree holding uncommitted work could classify SAFE and be deleted. To see every repo's worktrees at once, run `C:\GH\dotfiles\windows\Sweep-Worktrees.ps1`. `scripts/worktree-init.ps1` and `scripts/worktree-init.sh` are **not** forwarders: they are full copies in this repo, and the dotfiles `worktree-init.ps1` still differs (it runs `graft build` but copies no `.dev.vars`). Reconciling the two `.ps1` copies is tracked in deferredreward/bmw-dotfiles#85.

## Architecture

### Save protocol — the single reliability claim

The whole point of this project: **edits never touch DCS in the hot path.** Every keystroke flows:

1. Component updates local React state immediately.
2. Debounce → push op into IndexedDB outbox (`web/src/sync/outbox.ts`).
3. Drain worker FIFOs each op as `PATCH /api/rows/{kind}/{id}` (or `/verses/...`) with `If-Match: <expected_version>`.
4. **200** removes op, updates local version. **409** surfaces a merge prompt and re-queues. **401** triggers silent JWT refresh — outbox is never cleared on auth failure. **5xx/network** retries with backoff; durable across tab close.
5. The export (`ExportWorkflow`) renders D1 → TSV + USFM and commits each book × resource to its own DCS branch (`{BOOK}-be-{contributors}`, or `{BOOK}-bec-{contributors}` for a chapter-range export) with a PR into master. **On the live app (`bptranslate-dev`) no schedule exports the book files:** edits stay in D1 until an admin runs an export by hand (`POST /api/exports/run`). The nightly export cron (05:30 UTC) is registered only for the parked production tier. If an export fails, edits stay safe in D1 and the next export picks them up.

The fetch client in `web/src/sync/api.ts` is the only thing that talks to `/api/*`. Don't bypass it — its `If-Match` / 409 / 401 handling is what makes the outbox correct.

### Backend (`api/`)

- Cloudflare Workers + Hono router. Entry: `api/src/index.ts`. One Worker serves both `/api/*` and the SPA (bundled into `[assets]` via `wrangler.toml`).
- D1 SQLite stores tn/tq/twl rows, verses (`content_json` = `usfm-js` per-verse object), lexicon, edit_log audit, pipeline jobs, verse_statuses. Migrations in `api/migrations/`.
- R2 (`BLOBS`) stores USFM originals + export snapshots.
- Durable Object `ChapterRoom` (`api/src/chapterRoom.ts`) — per-`{book}/{chapter}` WS presence + change fanout. WS messages are hints; **HTTP + `If-Match` is the source of truth**.
- Workflow `ExportWorkflow` (`api/src/exportWorkflow.ts`) — DCS export, one retryable step per `book × resource`. On the live app an admin starts it with `POST /api/exports/run`; the 05:30 UTC nightly cron (`EXPORT_CRON` in `scheduled()`) is registered only for the parked production tier. The live app's daily `15 4 * * *` cron runs the same Workflow in context-only mode, which publishes only the AI context pack, not the book files. Two invariants, both added after a stale-D1 export silently reverted gatewayEdit work on master: (a) **stale or partial D1 must never overwrite master** — the pre-export DCS→D1 sync is batched to stay under Cloudflare's ~1000-subrequest cap (late-alphabet books used to die mid-sync), export has a freshness gate, and a shrink-guard rejects any render that would delete rows; (b) truncated DCS fetches are rejected rather than treated as authoritative. Reimport batches its upserts for the same subrequest-budget reason.
- The `*/5 * * * *` cron (registered on the live app and for production) polls non-terminal pipeline_jobs (AI auto-apply needs to fire even when no translator has a tab open). The `scheduled()` handler branches on `controller.cron`.
- Auth (`api/src/auth.ts`): DCS OAuth → our own JWT (TTL decoupled from DCS access token). Dev mode mints via `POST /api/auth/dev` (gated by `DEV_AUTH_ENABLED`); `web/src/App.tsx` silently mints on first load in `import.meta.env.DEV`.
- AI pipeline proxy: `/api/tn-quick` and `/api/pipelines/*` forward to `uw-bt-bot.fly.dev` (override via `TN_QUICK_URL` / `PIPELINE_API_BASE`). Absence of `BT_API_TOKEN` disables those routes.

### Frontend (`web/`)

- React 18 + Vite + MUI v6 + emotion. Vite dev server proxies `/api/*` → `127.0.0.1:8787` (Wrangler).
- Single `Shell` (3-column: Timeline rail · Scripture column · Resource column) with three scripture modes — **rows** (stacked active-verse card), **columns** (parallel doc), **book** (lazy-loaded whole book via IntersectionObserver). Alignment is a separate panel/dialog wrapping a custom HTML5 DnD aligner (NOT `enhanced-word-aligner-rcl`; see `docs/plan.md` for the Vite/Rollup bundler reason); a side-by-side ULT/UST variant lives in `SideBySideAligner.tsx`.
- Hooks: `useChapter` (rows + verses + statuses), `useBook` (summary for nav), `useLexicon` (UHAL + UGL by Strong's), `useCatalogs` (ta / tw type-ahead lists), `useAiDrafts`.
- Routing is hash-based: `#/{book}/{chapter}/{verse}` (see `parseHash` in `App.tsx`). `useBook` is hoisted in `App.tsx` so its chapter cache survives chapter navigation.
- USFM ↔ JSON via `usfm-js`. Word alignment data is part of the per-verse JSON tree; `\zaln-s`/`\zaln-e` round-trip losslessly. `web/src/lib/alignment.ts` and `web/src/lib/replace.ts` handle smart text edits that preserve alignments when word counts line up.
- Hebrew Unicode: UHB stores combining marks in legacy "consonant-dagesh-vowel" order; milestones from ZEC/LAM come out NFC. Every Hebrew↔Hebrew compare must go through `nfc()` from `web/src/lib/hebrew.ts` (see `docs/handoff.md` for measured impact).

### Edit engine (`web/src/lib/replace.ts`) — the alignment-preservation claim

Every inline text edit and find/replace flows through `smartEditVerse` / `smartReplaceVerse`. **The invariant: an edit must never unalign words it didn't touch.** The failure mode is whole-verse flattening — the naive rewrite collapses the verse to one text node, destroying every `\w` and every `\zaln-s` milestone, so the aligner ends up with neither targets to drag nor alignment to reuse. The module avoids this in two tiers: (1) *preserve* — when the change spans full words with matching word counts, rewrite each affected `\w` leaf in place, leaving surrounding/containing milestones untouched; (2) *localized rewrite* — drop only the top-level nodes overlapping the change range, splitting partially-affected milestones into before/after halves so survivors keep their source alignment. Pure insertions and pure deletions flow through the localized path too.

This surface is brittle and has been the source of repeated prod alignment loss. **Every edit-path bug gets a regression case added to `web/src/lib/replace.test.mjs`** (run via `npm --workspace web run test`) — the suite is the real safety net, not types. usfm-js quirks compound here: opening quotes/braces get parked on a marker node's `text` (markers can carry text), and combining-mark order differs between UHB and NFC milestones (compare via `nfc()`).

### Note save semantics

Notes save **only on an explicit Save click** — not on blur, and no longer on
deactivation/unmount (that older behaviour is gone; this section used to describe
it and was stale). Nothing leaves the browser until the user saves.

What keeps that safe is **persistence, not confirmation**: every keystroke is
stashed in the IndexedDB drafts store (`web/src/sync/drafts.ts`), restored on
mount, and surfaced as an "N unsaved" reminder that points back to Save. So an
editor that holds unsaved text must (a) write drafts to that store, (b) rehydrate
from it, and (c) clear the draft once the server confirms. `useUnsavedGuard`
covers reload/tab-close. Don't "fix" a data-loss bug in an editor by adding
save-on-unmount or a confirm dialog — wire it into the drafts store instead.
tW/tA article parts and note templates (`TemplateWorkspace`) were the last two
editors missing this and were wired up in the same way. Both are book-agnostic,
so their `DraftMeta` variants carry no book/chapter/verse — any consumer that
switches on `meta.kind` must special-case them rather than reading `m.book`.

### Admin surfaces — classic ↔ new desk parity

Two admin UIs coexist: classic `#/preferences` (`PreferencesWorkspace.tsx`) and the
new admin desk (`#/admin/*` plus the desk rail's More-tools pages).
`web/src/adminSurfaceMap.ts` is the registry linking them — one entry per
admin-facing feature, naming its home on each side (or an explicit gap with the
GitHub issue that tracks the port). **When you add, move, or remove an
admin-facing feature or section in either UI, update the map.** The guard
(`web/src/lib/adminSurfaceMap.test.mjs`, part of `npm --workspace web run test`)
cross-checks the map against `PreferencesWorkspace`'s `Section` union and
`AdminDesk`'s nav lists, so an unregistered section or nav destination fails the
suite with instructions. Enforcement is section/page-granular — a feature added
*inside* an existing section is on your honor plus this rule, not the test.
Don't build an admin feature in one UI without either wiring it
into the other or filing the gap issue the map demands. Classic may retire later
(#173); when it does, classic pointers get deleted entry-by-entry and the map
remains the desk's feature inventory.

### In-app guide (`help/`)

The Help panel's guide is Markdown in `help/en/` and `help/ar/`, with committed
screenshots in `help/screenshots/<lang>/`; `help/README.md` is the format
contract. **When you change a user-visible flow, update the matching article in
`help/en` and `help/ar`, rerun `npm run guide:screenshots`, then
`node scripts/build-help.mjs`.** CI runs `build-help.mjs --check` and fails on a
stale `web/src/help/helpIndex.generated.json`. A new screen (a new `view` in
`App.tsx`'s `Location`, or a new admin section) fails
`web/src/help/guideMap.test.mjs` until an article lists it under `routes:`.

### Concurrency tests (`tests/concurrency/`)

One Playwright worker, no test-level parallelism — every test shares the seeded ZEC fixture and races multiple `browserContext`s *inside* one test (the parallelism is per-test, not across tests). Running tests in parallel would cross the streams.

The `webServer` polls `/api/health` through Vite's proxy so it waits for **both** Vite and Wrangler to be up before tests start.

### Browser-driven verification

When wrapping up changes that touch frontend behavior — UI, auth flow, save path, history, anything that's only really verified by clicking through the app — drive Chrome yourself via the **Claude-in-Chrome MCP**. Don't hand the smoke test back to the user. `typecheck` and `npm run build` catch types and bundling; they don't catch "the button does nothing." The old handoff doc claim that "vite needs the user" is wrong — `npm run dev` runs cleanly with `Bash run_in_background`.

**Visual claims need pixels, not just DOM.** A 2026-08-22 RTL regression (Arabic scripture rendered LTR with the period on the wrong side, in the flows notes view, the night before a partner demo) survived a DOM-only "verification" pass: `dir` attributes were asserted on the classic editor screens while the demo's actual surface (`#/notes/...`) was never opened, and no screenshot was ever taken because the in-app browser pane wasn't compositing. Two standing rules: (a) claiming a screen "renders correctly" requires an actual screenshot of that screen — if the in-app pane can't composite, use Claude-in-Chrome or the chrome-devtools MCP rather than settling for text/DOM assertions; (b) RTL coverage means opening each distinct surface with Arabic content and looking at punctuation placement — the flows screens (`#/notes`, `#/questions`, home, admin desk) share no rendering code with the classic editor, so verifying one says nothing about the others.

Run order:
1. `Bash run_in_background: npm run dev` from the **main checkout** (vite watches main's files; either edit main's working tree directly, or pull the branch into main first — e.g. `git -C <main> merge --ff-only origin/<branch>`).
   - **From a worktree instead** (when main's ports are held by a peer, or you'd rather not touch main): the worktree path is fully supported — `scripts/worktree-init.ps1`, then either (a) `npm run build` + `wrangler dev --port <free> --ip 127.0.0.1 --assets "<abs worktree>/web/dist"` from `api/` (one server, SPA+API), or (b) vite from the worktree (it proxies `/api` → a Worker already running on `:8787`, whose seeded D1 is real even if it serves a stub SPA). Never kill a shared server/browser — pin a free port. **Full runbooks: Claude's session-memory notes `reference-worktree-dev-verification` and `reference-preview-mcp-fallback`** (the latter covers the Claude Preview MCP fallback when the chrome-devtools browser is already held).
2. `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/` to confirm both servers are up.
3. `mcp__Claude_in_Chrome__list_connected_browsers` → `select_browser` → `tabs_context_mcp({createIfEmpty: true})` → `navigate` to `http://localhost:5173`.
4. Use `browser_batch` for sequences (click → type → click → screenshot). Reach for `read_console_messages` and `read_network_requests` (URL-filter to `/api/`) on failures. `javascript_tool` is the escape hatch for poking at `localStorage` / `indexedDB` outbox state directly.
5. Stale localStorage state from earlier sessions is a recurring trap — when in doubt, `localStorage.removeItem('bible-editor.auth.token'); location.reload();` to force a fresh sign-in.

### Deploy

> **`npm run deploy` ships to PRODUCTION.** It resolves to `wrangler deploy --env production` (`api/package.json` `deploy` script). Do **not** use it for a dev push — it got us once already. To deploy the **dev** worker (`bptranslate-dev`), which is the live app, build the SPA then run a plain `wrangler deploy` (no `--env`) from `api/`:
> ```sh
> npm run build:web                              # from repo root → web/dist
> cd api && npx wrangler deploy                  # NO --env → dev worker bptranslate-dev (the live app)
> ```
> For D1, what keeps a `--remote` command off prod is the database **name**, not the missing `--env production`: name `bptranslate_dev` or `bptranslate_mltest_dev`. `bptranslate` is the prod database with or without the flag, because wrangler falls back to an account-wide name lookup. The two dev databases belong to the live app, so a flagless `--remote` write changes live data and a flagless `wrangler deploy` changes the live app: treat both as production actions.
>
> **Non-interactive gotcha:** two Cloudflare accounts are authed on this box, so `wrangler deploy` / `d1 ... --remote` fail with *"More than one account available… non-interactive mode"*. Export `CLOUDFLARE_ACCOUNT_ID=5a3ffd86280d3ed086be76d955829242` (unfoldingWord — where all three DBs `bptranslate`, `bptranslate_dev`, `bptranslate_mltest_dev` and the workers live, alongside the old `bible_editor*` set) for the command. Commands that name the `_dev` DBs never touch prod `bptranslate`; a `--remote` command that names `bptranslate` does, with or without `--env production`.

For the parked prod tier only (not the way to deploy the live app): `npm run deploy` from the repo root builds `web/dist`, applies migrations to the prod D1 `bptranslate`, then runs `wrangler deploy --env production` from `api/`. In either tier the Worker serves both `/api/*` and the SPA. See [`docs/deploy.md`](docs/deploy.md) for first-time provisioning (D1 create, R2 bucket, secrets `JWT_SIGNING_KEY` / `DCS_CLIENT_ID` / `DCS_CLIENT_SECRET` / `DCS_SERVICE_TOKEN` / `BT_API_TOKEN`).

**From GitHub Actions:** the only deploy workflow in this fork is `.github/workflows/deploy-dev.yml` ("Deploy to dev"), manual-only via *Run workflow*, and it ships the **dev** worker (flagless `wrangler deploy`). There is deliberately no prod deploy button here. The Cloudflare credentials it needs were missing until 2026-11-09 (#823): `CLOUDFLARE_ACCOUNT_ID` is a repo secret, and `CLOUDFLARE_API_TOKEN` belongs in the `dev` GitHub Environment (see below). **The current token is prod-capable:** it is a user API token with account-level Workers Scripts:Edit + D1:Edit, so it can deploy the prod Worker name and write prod D1. Cloudflare documents a narrower option, an account-owned API token with the Editor role on the single Worker `bptranslate-dev` ([Workers authorization](https://developers.cloudflare.com/workers/authorization/)); D1 has no per-database scope, so even that token can write prod D1. Rotating to it is #824. A dispatch runs the workflow file from whichever ref you select. The old prod-deploying `deploy.yml` on stale branches can't be dispatched (GitHub only offers files that exist on the default branch), and repo secrets reach any workflow run on a same-repo branch, so as a repo secret the token was usable by anyone who pushed an edited `deploy-dev.yml` on a branch. That is why the deploy job declares `environment: dev`, an environment that only accepts deployments from `main`, and why the token must be a `dev` environment secret and never a repo secret (check: `gh secret list --repo unfoldingWord-box3/BPtranslate` must not list it; add `--env dev` to see it there). This confines the token to code on `main`, not to trusted people: the "Protect main" ruleset requires a PR but 0 approvals, so anyone with push access can still self-merge an edited workflow and dispatch it. The job applies D1 migrations to both remote dev databases before deploying (the guardrail there is the database *name*, not the absent `--env` — wrangler falls back to account-wide name lookup). Worker secrets are per-script — `bptranslate-dev` has its own set, and people sign in to it and run AI jobs on it, so its sign-in and AI secrets are already set: don't set them again because of a setup note. A newly created Worker starts with none: its first deploy succeeds and then sign-in fails until `docs/cloudflare-migration-2026-09.md` step 3 has been run for it. Local dev note: `SUPER_ADMINS` is empty in wrangler.toml on purpose; every checkout's `api/.dev.vars` needs `SUPER_ADMINS=dev` (see `.dev.vars.example`) or local workspace switching silently 403s. `worktree-init.ps1` copies `.dev.vars` from main automatically.

Prod-only vars (`ALLOWED_ORIGINS`, `DEV_AUTH_ENABLED=false`) live in `[env.production.vars]` so the default env stays dev-friendly. Don't put prod values at the top level — that broke local dev once already.
