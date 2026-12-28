// Offline tests for fetchWithRetry (#1006): a passing 503 from GitHub must not
// turn the nightly bot model check red. Run via `npm test` in api/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchWithRetry } from "./fetchRetry.ts";

/** Runs fetchWithRetry over scripted outcomes: a status number, or an Error to throw. */
async function run(outcomes) {
  const responses = [];
  const waits = [];
  let calls = 0;
  const attempt = async () => {
    const outcome = outcomes[calls++];
    if (outcome === undefined) throw new Error("called more often than expected");
    if (outcome instanceof Error) throw outcome;
    const res = { status: outcome };
    responses.push(res);
    return res;
  };
  const sleep = async (ms) => void waits.push(ms);
  let res;
  let err;
  try {
    res = await fetchWithRetry(attempt, sleep);
  } catch (e) {
    err = e;
  }
  return { res, err, calls, waits, responses };
}

test("fetchWithRetry: 503 then 200 succeeds", async () => {
  const r = await run([503, 200]);
  assert.equal(r.res?.status, 200);
  assert.equal(r.calls, 2);
  assert.deepEqual(r.waits, [5_000]);
});

test("fetchWithRetry: network error then 200 succeeds", async () => {
  const r = await run([new TypeError("fetch failed"), 200]);
  assert.equal(r.res?.status, 200);
  assert.equal(r.calls, 2);
});

test("fetchWithRetry: three 503s return the last response after exactly 3 calls", async () => {
  const r = await run([503, 503, 503]);
  assert.equal(r.err, undefined);
  assert.equal(r.calls, 3);
  assert.equal(r.res, r.responses[2]);
  assert.deepEqual(r.waits, [5_000, 15_000]);
});

test("fetchWithRetry: three network errors rethrow the last one", async () => {
  const last = new Error("third");
  const r = await run([new Error("first"), new Error("second"), last]);
  assert.equal(r.err, last);
  assert.equal(r.calls, 3);
  assert.deepEqual(r.waits, [5_000, 15_000]);
});

test("fetchWithRetry: 404 is called once", async () => {
  const r = await run([404]);
  assert.equal(r.res?.status, 404);
  assert.equal(r.calls, 1);
  assert.deepEqual(r.waits, []);
});

test("fetchWithRetry: 429 is retried", async () => {
  const r = await run([429, 200]);
  assert.equal(r.res?.status, 200);
  assert.equal(r.calls, 2);
});
