import test from "node:test";
import assert from "node:assert/strict";
import { redoStartText } from "./redoStartText.ts";

// Rapid check's line after Redo with AI (#971): it says "started" only when a
// job was started.

const startedText = "Started.";

test("every note sent: only the started line", () => {
  assert.equal(redoStartText({ started: 3, startedText, skipped: "", failure: null }), "Started.");
});

test("some sent, some skipped: the started line, then the reasons", () => {
  assert.equal(
    redoStartText({ started: 2, startedText, skipped: "Skipped: 1.", failure: null }),
    "Started. Skipped: 1.",
  );
});

test("a later job refused: the started line, the reasons, then the failure", () => {
  assert.equal(
    redoStartText({ started: 50, startedText, skipped: "Skipped: 1.", failure: "Did not run (409)." }),
    "Started. Skipped: 1. Did not run (409).",
  );
});

test("every note skipped: only the reasons", () => {
  assert.equal(redoStartText({ started: 0, startedText, skipped: "Skipped: 2.", failure: null }), "Skipped: 2.");
});

test("the only job refused: the reasons and the failure, not 'started'", () => {
  assert.equal(
    redoStartText({ started: 0, startedText, skipped: "", failure: "Did not run (409)." }),
    "Did not run (409).",
  );
  assert.equal(
    redoStartText({ started: 0, startedText, skipped: "Skipped: 2.", failure: "Did not run (409)." }),
    "Skipped: 2. Did not run (409).",
  );
});
