// A disabled MUI button or chip ignores the pointer, so its own `title` never
// shows. The reason has to sit on a Tooltip around a span instead (#971, #974).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../components/${rel}`, import.meta.url), "utf8");

test("Alignment's blocked lane and Dual buttons put their reason on a Tooltip", () => {
  const src = read("flows/TranslateAlignScreen.tsx");
  assert.match(src, /<Tooltip key=\{[^}]*\} title=\{opts\?\.blockedReason \?\? ""\}>\s*<span/);
  assert.match(src, /blockedReason: lane !== l && dirty \? t\("flowAlign\.desk\.laneSwitchBlocked"\)/);
  assert.match(src, /blockedReason: dualProps \? undefined : t\("flowAlign\.screen\.noDualContent", dualNames\)/);
  assert.match(src, /dualNames = \{\s*left: versionLabel\(projectConfig, LANE_LEFT\),\s*right: versionLabel\(projectConfig, LANE_RIGHT\),?\s*\}/);
});

test("the review queue's blocked Preserve, Hint and Delete put their reason on a Tooltip", () => {
  const src = read("ReviewQueue.tsx");
  for (const reason of ['t("flowReview.queue.preserveNotesOnly")', 't("flowReview.queue.hintNotesOnly")', "lockReasonDelete"]) {
    const tooltips = [...src.matchAll(/<Tooltip title=\{([^}]*)\}>\s*<span/g)].map((m) => m[1]);
    assert.ok(tooltips.some((title) => title.includes(reason)), `${reason} is not on a Tooltip around a span`);
  }
});
