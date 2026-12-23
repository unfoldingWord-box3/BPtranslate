# Deploy — Cloudflare

> **Migrated from the `bible-editor-*` resource set on 2026-09-16 (issue
> #444).** Every name and id below changed: worker `bible-editor-api` →
> `bptranslate` (dev `bible-editor-api-dev` → `bptranslate-dev`), D1
> `bible_editor`/`bible_editor_dev`/`bible_editor_mltest_dev` →
> `bptranslate`/`bptranslate_dev`/`bptranslate_mltest_dev`, R2
> `bible-editor-blobs*` → `bptranslate-blobs*`, Workflow
> `bible-editor-export*` → `bptranslate-export*`. The account is unchanged
> (unfoldingWord, `5a3ffd86280d3ed086be76d955829242`). The migration steps
> are in [`cloudflare-migration-2026-09.md`](cloudflare-migration-2026-09.md).
>
> **The live app is the dev Worker `bptranslate-dev`, and `bptranslate_dev`
> holds its live data (status 2026-12-23).** Don't repeat the data export and
> import into it. The production Worker is parked and has never been deployed.
> The production commands on this page (`npm run deploy`, and anything with
> `--env production` or the database name `bptranslate`) are for setting up that
> tier later, not for updating the live app. To deploy the live app, see
> *Deploy* in [`CLAUDE.md`](../CLAUDE.md).

Tactical 7-month tool. One Worker serves both `/api/*` and the SPA from the
same origin; the SPA bundle ships as static assets bound into the Worker. A
single `npm run deploy` from the repo root publishes everything to the
production tier (parked, see above).

This is a runbook, not a tutorial. It assumes you have:

- A Cloudflare account with **Workers Paid** ($5/month) enabled — required
  for D1, Durable Objects, Workflows, and the nightly Cron trigger.
- `wrangler` ≥ 4.0 on your `PATH` (already in `api/devDependencies`).
- Authenticated wrangler: `npx wrangler login`.

## Test the workflow locally first

You do not need any of the Cloudflare provisioning below to exercise the
nightly export end-to-end on your laptop. Miniflare runs the Workflow
runtime locally.

```sh
# 1. Apply the new migration (book_usfm_meta) to local D1.
cd api && npx wrangler d1 migrations apply bptranslate_dev --local && cd ..

# 2. Re-import any book whose USFM headers you want preserved (optional —
#    older imports still export with synthesized minimal headers).
node scripts/import-book.mjs ZEC
cd api && npx wrangler d1 execute bptranslate_dev --local --file=../scripts/out/import-ZEC.sql && cd ..

# 3. Run the stack.
npm run dev

# 4. Trigger a manual export (auth required — use the dev-mint flow).
curl -c /tmp/be-cookies.txt -s -X POST http://localhost:8787/api/auth/dev \
  -H "Content-Type: application/json" \
  -d '{"username":"dev"}'
CSRF=$(awk '/be_csrf/ {print $7}' /tmp/be-cookies.txt)
curl -X POST http://localhost:8787/api/exports/run \
  -b /tmp/be-cookies.txt \
  -H "X-CSRF-Token: $CSRF" \
  -H "Content-Type: application/json" \
  -d '{ "book": "ZEC", "dryDcs": true }'
# → { "id": "...", "status": "queued" }

# 5. Watch the snapshot table.
curl -s http://localhost:8787/api/exports | jq '.snapshots[0:5]'

# 6. Inspect the rendered files in local R2 storage.
cd api && npx wrangler r2 object list bptranslate-blobs-dev --local --prefix exports/ && cd ..
```

`dryDcs: true` skips the Gitea commit even if `DCS_SERVICE_TOKEN` is set;
files still land in R2 and snapshots still record. Drop it once you want to
push to a real DCS branch.

## First production deploy

### 1. Create the D1 database

```sh
cd api
npx wrangler d1 create bptranslate
# → copy the printed database_id into wrangler.toml's [[d1_databases]] block
```

Already done for this deployment on 2026-09-16 — the three databases exist and
their ids are already in `wrangler.toml`: `bptranslate`
(`247c4a41-eaf4-4d49-bce2-68f4d1bbe00e`), `bptranslate_dev`
(`c4ae5e6d-6fb4-4ffc-a82a-008e793c691c`) and `bptranslate_mltest_dev`
(`5c09dc0f-7bb4-4177-a167-3ffe17944866`), as are the R2 buckets
`bptranslate-blobs` and `bptranslate-blobs-dev`. All were **empty** when they
were created; `bptranslate_dev` now holds the live app's data.

Replace the `database_id` value (in both the top-level `[[d1_databases]]`
block and the `[[env.production.d1_databases]]` block) with the printed id.
Then apply all migrations to the remote prod DB:

```sh
npx wrangler d1 migrations apply bptranslate --remote --env production
```

Migration filenames are authoritative. The repo has historical duplicate
numeric prefixes (`0025_*` and `0026_*`), so do not refer to a migration by
number alone in runbooks or PR notes; use the full filename.

### 1a. Restore the editor allowlist (rebuild or fresh database — required)

Migration `0016_user_roles.sql` seeds **only** the admin, because the migration
set runs against every database including each new per-org one, which must not
inherit prod's editors. Prod still uses `user_roles` as its actual access gate
(no Door43 org-roles yet, and `SUPER_ADMINS = ""` in `[env.production.vars]`, so
there is no bypass). **A migrations-only rebuild therefore locks the 10
production editors out entirely** — `callbackDcsAuth` checks `user_roles` before
upserting into `users`, so they cannot even mint a JWT. Restore them explicitly:

```sh
npx wrangler d1 execute bptranslate --remote --env production \
  --file=../scripts/seed-prod-editor-allowlist.sql
```

Verify the row count before moving on:

```sh
npx wrangler d1 execute bptranslate --remote --env production \
  --command "SELECT role, count(*) FROM user_roles GROUP BY role;"
```

Skip this step only when provisioning a fresh non-production org database — those
are supposed to start with the admin alone.

The 2026-09-16 migration to `bptranslate` created an **empty** prod database, so
this step is required there too unless the prod data is imported wholesale from
a `bible_editor` export (which already carries `user_roles`). See
[`cloudflare-migration-2026-09.md`](cloudflare-migration-2026-09.md).

### 2. Create the R2 bucket

```sh
npx wrangler r2 bucket create bptranslate-blobs
```

The bucket name in `wrangler.toml` already matches; no edit needed.

### 3. Set secrets

Secrets are scoped per env in wrangler v4. With the `[env.production]` env
named, every `wrangler secret put` for the prod worker needs `--env
production`:

```sh
# 32+ char random key used to sign our JWTs. Generate fresh per environment.
openssl rand -hex 32 | npx wrangler secret put JWT_SIGNING_KEY --env production

# DCS OAuth app — register at https://git.door43.org/user/settings/applications.
# Redirect URI must be: https://<your-worker>.workers.dev/api/auth/dcs/callback
# For this deployment that is:
#   https://bptranslate.unfoldingword.workers.dev/api/auth/dcs/callback
# The dev worker needs its OWN application (callback
# https://bptranslate-dev.unfoldingword.workers.dev/api/auth/dcs/callback) —
# DCS matches the redirect exactly, and secrets are per-script anyway.
npx wrangler secret put DCS_CLIENT_ID --env production
npx wrangler secret put DCS_CLIENT_SECRET --env production

# Service-account token for the nightly export. Create a personal access token
# for a dedicated DCS service user. Scope: write:repository on the export fork.
# Optional — leave unset to skip DCS commits (snapshots still land in R2).
npx wrangler secret put DCS_SERVICE_TOKEN --env production

# Shared service token for the unfoldingWord bot platform (uw-bt-bot.fly.dev).
# Authorizes /api/tn-quick (single-note AI) and /api/pipelines/* (chapter-scale
# AI). Without it both routes return 503 tn_quick_disabled and the UI shows
# "AI generation unavailable." Obtain from the bot-platform team or reuse the
# value from api/.dev.vars.
npx wrangler secret put BT_API_TOKEN --env production

# Wraps org-supplied BYO AI provider API keys before they hit D1 (aiKeyCrypto.ts).
# Base64-encoded 32 random bytes; generate with: openssl rand -base64 32
# Without it, the "bring your own AI provider" option stays disabled.
openssl rand -base64 32 | npx wrangler secret put AI_KEY_WRAPPING_KEY --env production
```

### 4. Lock down the public-facing vars

Prod-only overrides go in `[env.production.vars]` (NOT the top-level
`[vars]`, which `wrangler dev` reads for local dev). Edit `wrangler.toml`:

```toml
[env.production.vars]
ALLOWED_ORIGINS = "https://bptranslate.unfoldingword.workers.dev"
DEV_AUTH_ENABLED = "false"
DCS_EXPORT_OWNER = "your-service-account-username"   # owns the fork repos
```

Export branch names are generated by the Worker per book/resource from the
book and human contributor set, for example `ZEC-be-alice-bob`. There is no
`DCS_EXPORT_BRANCH` setting.

`ALLOWED_ORIGINS` is comma-separated. List every origin that should be
allowed to call the API (custom domain too, if you set one up). An empty
value falls back to localhost only — production calls will be CORS-blocked.

`DEV_AUTH_ENABLED=false` disables `/api/auth/dev`, the local-dev token mint.
Production must use the DCS OAuth flow.

### 5. Import seed data

The remote D1 starts empty. Run the importer for each book you want active,
then apply the generated SQL to **remote**:

```sh
cd ..  # back to repo root
node scripts/import-book.mjs ZEC
cd api && npx wrangler d1 execute bptranslate --remote --env production \
  --file=../scripts/out/import-ZEC.sql && cd ..

# Lexicon (UHAL + UGL) — large file, takes a minute.
node scripts/import-lexicon.mjs
cd api && npx wrangler d1 execute bptranslate --remote --env production \
  --file=../scripts/out/import-lexicon.sql && cd ..
```

### 6. Deploy

```sh
# From the repo root. Builds web/dist then `wrangler deploy --env production`
# from api/. The --env flag activates the [env.production.*] blocks in
# wrangler.toml; `name` is repeated inside that block so the deploy lands on
# the existing `bptranslate` worker (no name suffix).
npm run deploy
```

This bundles the SPA into the Worker as static assets, registers the
Workflow class, and schedules the nightly cron. First deploy also creates
the Workflow binding on Cloudflare.

### 7. Verify

```sh
# API health
curl https://bptranslate.unfoldingword.workers.dev/api/health

# Trigger a real export (after one signed-in editor session has written
# anything to the row tables). DRY-RUN first — verify rendered files
# under R2 before pushing to DCS.
curl -X POST https://<host>/api/exports/run \
  -b cookies.txt \
  -H "X-CSRF-Token: <be_csrf cookie value>" \
  -H "Content-Type: application/json" \
  -d '{ "dryDcs": true }'

# Inspect snapshot rows
curl https://<host>/api/exports?limit=20
```

## Operating

- **Logs**: `npm --workspace api run tail` (wrangler tail).
- **Workflow status**: Cloudflare dashboard → Workers & Pages → your worker
  → Workflows tab. Each scheduled run appears as an instance with per-step
  state — green for committed, red for failed.
- **Replay a failed export**: trigger `POST /api/exports/run` with the
  failed book + resource. The workflow records a new snapshot row; if DCS
  is up the commit lands.
- **Rotate JWT key**: `wrangler secret put JWT_SIGNING_KEY --env production`
  with a new value. Existing tokens stop validating immediately — all editors
  get bounced to sign-in. Outbox edits survive.

## Known gaps before first prod use

- **`book_usfm_meta` is populated only by the updated importer.** Books
  imported before this migration ship USFM with synthesized headers (\id,
  \h, \toc*, \mt1 set to the book code). Re-run `import-book.mjs` for any
  book you care about before the first nightly export.
- **Repo conventions are hardcoded** to unfoldingWord (`en_tn`, `en_tq`,
  `en_twl`, `en_ult`, `en_ust`). If you fork to different repo names,
  override in `api/src/export.ts → RESOURCE_TARGETS`.
- **The cron always exports every imported book.** With <10 active books
  and <50 commits/run, this is well within Gitea's rate limits, but skip-
  when-unchanged could be added later via a `MAX(updated_at)` vs last-
  snapshot check.
