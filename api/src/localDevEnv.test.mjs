// api/.env is committed so that every local `wrangler dev` started from api/
// turns off wrangler's request recording (#997). Wrangler loads it into its own
// process for every command, deploys included, so it must hold that one switch
// and nothing else: never a secret or a credential.
//
// Run: cd api && npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

test("api/.env turns off wrangler's local request recording and sets nothing else", () => {
  const env = readFileSync(fileURLToPath(new URL("../.env", import.meta.url)), "utf8");
  assert.deepEqual({ ...parseEnv(env) }, { X_LOCAL_OBSERVABILITY: "false" });
});

// An upgrade that renames the switch would silently bring the recording back.
test("the installed wrangler still reads X_LOCAL_OBSERVABILITY", () => {
  const cli = fileURLToPath(import.meta.resolve("wrangler"));
  assert.ok(readFileSync(cli, "utf8").includes('"X_LOCAL_OBSERVABILITY"'), `${cli} no longer mentions it`);
});
