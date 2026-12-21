// When does a Help search count as "found nothing" (issue #547)? One record per
// settled query, never a half-typed word, never the Ask AI box.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMissRecorder, MISS_MAX_CHARS, MISS_SETTLE_MS } from "./missRecorder.ts";
import { searchHelp } from "./search.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const ARTICLES = [
  { id: "notes", title: "Translating notes", routes: [], roles: ["editor"], keywords: ["save"], headings: [], body: "Save a note." },
];

// Drives the recorder the way HelpDrawer's effect does: each change of the
// search box cancels the previous watch and starts a new one.
function setup(t) {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const sent = [];
  const recorder = createMissRecorder((query, lang) => sent.push([query, lang]));
  let stop;
  const show = (query, lang = "en") => {
    stop?.();
    stop = recorder.watch(query, searchHelp(ARTICLES, query).length, lang);
  };
  const type = (text, msPerKey = 400) => {
    for (let i = 1; i <= text.length; i++) {
      show(text.slice(0, i));
      mock.timers.tick(msPerKey);
    }
  };
  return { sent, recorder, show, type, close: () => stop?.(), wait: (ms = MISS_SETTLE_MS) => mock.timers.tick(ms) };
}

test("a word typed letter by letter is recorded once, whole, after the pause", (t) => {
  const { sent, type, wait } = setup(t);
  type("zebrafish");
  assert.deepEqual(sent, []);
  wait();
  assert.deepEqual(sent, [["zebrafish", "en"]]);
  wait(60_000);
  assert.equal(sent.length, 1);
});

test("a search that finds an article is not recorded", (t) => {
  const { sent, type, wait } = setup(t);
  type("notes");
  wait();
  assert.deepEqual(sent, []);
});

test("the same search counts once per panel session, and again in the next one", (t) => {
  const { sent, recorder, show, wait } = setup(t);
  for (const q of ["zebra", "", " Zebra ", "zebra stripes", "zebra"]) {
    show(q);
    wait();
  }
  assert.deepEqual(sent, [["zebra", "en"], ["zebra stripes", "en"]]);
  recorder.reset();
  show("zebra ");
  wait();
  assert.equal(sent.length, 3);
});

test("closing the panel before the pause ends records nothing", (t) => {
  const { sent, show, close, wait } = setup(t);
  show("zebra");
  wait(MISS_SETTLE_MS - 1);
  close();
  wait();
  assert.deepEqual(sent, []);
});

test("not a topic: one letter, only punctuation, only stray letters, a pasted paragraph", (t) => {
  const { sent, show, wait } = setup(t);
  for (const q of ["z", "?!", "x y", "z".repeat(MISS_MAX_CHARS + 1)]) {
    show(q);
    wait();
  }
  assert.deepEqual(sent, []);
});

// The Ask AI box also runs searchHelp for its suggestions. Its text must never
// be recorded, so only the search box's own component may touch the recorder.
test("only HelpDrawer's search box records; the Ask AI path never does", () => {
  const src = path.join(here, "..");
  const users = readdirSync(src, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && f !== path.join("help", "missRecorder.ts"))
    .filter((f) => /missRecorder|createMissRecorder|recordHelpSearchMiss/.test(readFileSync(path.join(src, f), "utf8")))
    .sort();
  assert.deepEqual(users, [path.join("help", "HelpDrawer.tsx"), path.join("sync", "api.ts")]);
  const drawer = readFileSync(path.join(here, "HelpDrawer.tsx"), "utf8");
  // The one watch() call is fed by the search box state, and AskAi gets no recorder.
  assert.deepEqual(drawer.match(/\.watch\([^)]*\)/g), [".watch(query, hits.length, guideLang)"]);
  assert.doesNotMatch(drawer.match(/<AskAi[\s\S]*?\/>/)[0], /miss/i);
});
