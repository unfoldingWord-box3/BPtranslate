// Guard for the Cron schedule panel on the Observe page (#1001): it is
// hand-written text, so check it against the crons in api/wrangler.toml. Every
// registered job needs a row, and a job registered in only one environment must
// not show as live in the other.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel) => readFileSync(path.join(repoRoot, rel), "utf8");

const toml = read("api/wrangler.toml");
function cronsIn(table) {
  const body = toml.split(/^(?=\[)/m).find((s) => s.startsWith(`[${table}]`));
  const list = body?.match(/^crons = \[(.*)\]/m);
  assert.ok(list, `Parser rot: no crons under [${table}]`);
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// "15 4 * * *" → "04:15 UTC"; "*/5 * * * *" → "*/5 min".
function rowLabel(cron) {
  const [min, hour] = cron.split(" ");
  if (min.startsWith("*/")) return `${min} min`;
  return `${hour.padStart(2, "0")}:${min.padStart(2, "0")} UTC`;
}

const screen = read("web/src/components/flows/ObserveScreen.tsx");
const start = screen.indexOf('t("moreTools.observe.cronScheduleTitle")');
const panel = screen.slice(start, screen.indexOf("</Panel>", start));

const rows = new Map(
  panel.split('<bdi dir="ltr">').slice(1).map((chunk) => [chunk.slice(0, chunk.indexOf("</bdi>")), chunk]),
);

// Which status the row shows with nightly exports on (production) and off (the live dev Worker).
function rowStatus(row) {
  const either = row.match(/\{me\?\.nightlyExportsEnabled \? \(([\s\S]*?)\) : \(([\s\S]*?)\)\}\s*<\/Typography>/);
  const live = (s) => s.includes("observe.liveChip");
  return either ? { on: live(either[1]), off: live(either[2]) } : { on: live(row), off: live(row) };
}

test("the Cron schedule panel shows each registered job as live only where it is registered", () => {
  assert.ok(start > 0 && rows.size >= 3, "Parser rot: Cron schedule panel rows not found");
  const production = cronsIn("env.production.triggers").map(rowLabel);
  const dev = cronsIn("triggers").map(rowLabel);
  for (const label of new Set([...production, ...dev, ...rows.keys()])) {
    assert.ok(rows.has(label), `no row for the ${label} job in the Cron schedule panel`);
    assert.deepEqual(
      rowStatus(rows.get(label)),
      { on: production.includes(label), off: dev.includes(label) },
      `wrong status on the ${label} row`,
    );
  }
});

test("the Observe page does not name the retired export branch", () => {
  for (const file of ["web/src/components/flows/ObserveScreen.tsx", "web/src/i18n/locales/en.json", "web/src/i18n/locales/ar.json"]) {
    assert.ok(!read(file).includes("live-snapshot"), `${file} mentions live-snapshot; exports use one branch per book`);
  }
});
