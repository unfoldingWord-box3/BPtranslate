// Help searches that found nothing (issue #547): recording, the admin list,
// and the 90-day purge. Real node:sqlite behind a D1-shaped adapter, with the
// real migration 0091 and the real auth middleware.
//
//   node --experimental-strip-types --no-warnings --test src/help/helpMisses.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { SignJWT } from "jose";
import { attachAuth, requireCsrf } from "../auth.ts";
import { blockViewerWrites } from "../viewerGuard.ts";
import { makeHelpRoutes } from "./helpRoutes.ts";
import { MAX_MISSES_PER_DAY, MAX_MISS_CHARS, purgeOldHelpMisses } from "./helpMisses.ts";

const SIGNING = "test-signing-key-that-is-at-least-32-bytes-long";
const PATH = "/api/help/search-misses";
const DAY = 86_400;
const NOW = new Date("2026-12-21T12:00:00Z");
const NOW_S = NOW.getTime() / 1000;

function makeD1(db) {
  const bound = (sql, params) => ({
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...params).changes) } }),
  });
  return { prepare: (sql) => ({ bind: (...p) => bound(sql, p), ...bound(sql, []) }) };
}

function setup({ migrated = true } = {}) {
  const db = new DatabaseSync(":memory:");
  if (migrated) db.exec(readFileSync(new URL("../../migrations/0091_help_search_misses.sql", import.meta.url), "utf8"));
  const app = new Hono();
  app.use("*", attachAuth);
  app.use("/api/*", blockViewerWrites);
  app.use("*", requireCsrf);
  app.route("/api/help", makeHelpRoutes({ now: () => NOW }));
  const d1 = makeD1(db);
  const env = { JWT_SIGNING_KEY: SIGNING, JWT_ISSUER: "bible-editor", DCS_BASE_URL: "https://git.door43.org", DB: d1 };
  // role null = signed out (but with a matching CSRF pair, so auth decides).
  const send = async (method, { role = "editor", body } = {}) => {
    const cookies = ["be_csrf=c1"];
    if (role) {
      const s = Math.floor(Date.now() / 1000);
      const tok = await new SignJWT({ username: "secret-user", role, ws: "default" })
        .setProtectedHeader({ alg: "HS256" }).setSubject("4242").setIssuer("bible-editor")
        .setIssuedAt(s).setExpirationTime(s + 3600).sign(new TextEncoder().encode(SIGNING));
      cookies.push(`be_access=${tok}`);
    }
    return app.request(PATH, {
      method,
      headers: { cookie: cookies.join("; "), "x-csrf-token": "c1", "content-type": "application/json" },
      ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    }, env);
  };
  const add = (query, ageDays, lang = "en") =>
    db.prepare("INSERT INTO help_search_misses (query, lang, created_at) VALUES (?, ?, ?)").run(query, lang, NOW_S - ageDays * DAY);
  const rows = () => db.prepare("SELECT * FROM help_search_misses ORDER BY id").all().map((r) => ({ ...r }));
  return { db, d1, send, add, rows };
}

test("records a miss: normalized text, language and time, and nothing about the user", async () => {
  const { send, rows } = setup();
  const res = await send("POST", { body: { query: "  Export   to PDF\n", lang: "en" } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { recorded: true });
  // Every column of the row: no username, no user id.
  assert.deepEqual(rows(), [{ id: 1, query: "export to pdf", lang: "en", created_at: NOW_S }]);
});

test("invisible direction marks are dropped, so repeats group and text can't be disguised", async () => {
  const { send, rows } = setup();
  await send("POST", { body: { query: "\u202Ezebra\u202C \u200Fpdf\u2069", lang: "en" } });
  assert.deepEqual(rows().map((r) => r.query), ["zebra pdf"]);
  assert.equal((await send("POST", { body: { query: "\u200F\u200F\u200F", lang: "en" } })).status, 400);
});

test("Arabic text is kept as typed (readable for the admin), and a viewer's search counts too", async () => {
  const { send, rows } = setup();
  assert.equal((await send("POST", { role: "viewer", body: { query: "طباعة ورقية", lang: "ar" } })).status, 200);
  assert.deepEqual(rows().map((r) => [r.query, r.lang]), [["طباعة ورقية", "ar"]]);
});

test("rejects signed-out callers and bad input, storing nothing", async () => {
  const { send, rows } = setup();
  assert.equal((await send("POST", { role: null, body: { query: "pdf", lang: "en" } })).status, 401);
  const bad = [
    "not json",
    null,
    { lang: "en" },
    { query: 7, lang: "en" },
    { query: "x", lang: "en" },
    { query: " x ", lang: "en" },
    { query: "?!…", lang: "en" },
    { query: "x".repeat(MAX_MISS_CHARS + 1), lang: "en" },
    { query: "pdf" },
    { query: "pdf", lang: "xx" },
    { query: "pdf", lang: "toString" },
    { query: "pdf", lang: ["en"] },
  ];
  for (const body of bad) {
    const res = await send("POST", { body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(rows(), []);
  assert.equal((await send("POST", { body: { query: "x".repeat(MAX_MISS_CHARS), lang: "en" } })).status, 200);
});

test("a loop can't fill the table: at most MAX_MISSES_PER_DAY rows in 24 hours, older rows don't count", async () => {
  const { send, add, rows } = setup();
  add("older", 2);
  for (let i = 0; i < MAX_MISSES_PER_DAY - 1; i++) add(`q${i}`, 0.5);
  assert.deepEqual(await (await send("POST", { body: { query: "last one", lang: "en" } })).json(), { recorded: true });
  const over = await send("POST", { body: { query: "one too many", lang: "en" } });
  assert.equal(over.status, 200);
  assert.deepEqual(await over.json(), { recorded: false });
  assert.equal(rows().length, MAX_MISSES_PER_DAY + 1);
});

test("admin list: most common first, per language, newest time, only the last 90 days", async () => {
  const { send, add } = setup();
  add("pdf", 3);
  add("pdf", 1);
  add("pdf", 95); // missed by a purge: not counted, not shown
  add("pdf", 2, "ar");
  add("print", 1);
  add("ancient", 91);
  const res = await send("GET", { role: "admin" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    misses: [
      { query: "pdf", lang: "en", count: 2, lastAt: NOW_S - DAY },
      { query: "print", lang: "en", count: 1, lastAt: NOW_S - DAY },
      { query: "pdf", lang: "ar", count: 1, lastAt: NOW_S - 2 * DAY },
    ],
    notMigrated: false,
  });
});

test("admin list is admin-only", async () => {
  const { send } = setup();
  assert.equal((await send("GET", { role: null })).status, 401);
  assert.equal((await send("GET", { role: "viewer" })).status, 403);
  assert.equal((await send("GET", { role: "editor" })).status, 403);
});

test("before migration 0091: recording is a quiet no-op, the list says so, the purge does not throw", async () => {
  const { send, d1 } = setup({ migrated: false });
  const post = await send("POST", { body: { query: "pdf", lang: "en" } });
  assert.equal(post.status, 200);
  assert.deepEqual(await post.json(), { recorded: false });
  const get = await send("GET", { role: "admin" });
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), { misses: [], notMigrated: true });
  await purgeOldHelpMisses(d1, NOW);
});

test("purge deletes a 91-day-old row and keeps an 89-day-old one", async () => {
  const { d1, add, rows } = setup();
  add("old", 91);
  add("recent", 89);
  await purgeOldHelpMisses(d1, NOW);
  assert.deepEqual(rows().map((r) => r.query), ["recent"]);
});
