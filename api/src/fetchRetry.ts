// Retry for the network check scripts (#1006): one 503 from GitHub must not
// turn a nightly check red. Unit-tested offline in fetchRetry.test.mjs.

/** Waits before the second and third attempts. */
const WAITS_MS = [5_000, 15_000];

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Calls `attempt` up to 3 times, retrying a thrown error, HTTP 429 and HTTP 5xx.
 * Any other response comes back at once. When every attempt fails, the last
 * response is returned, or the last error rethrown, for the caller to report.
 * `attempt` makes the whole request, so each try gets its own timeout signal.
 */
export async function fetchWithRetry<R extends { status: number }>(
  attempt: () => Promise<R>,
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<R> {
  for (const wait of WAITS_MS) {
    let reason: string;
    try {
      const res = await attempt();
      if (res.status !== 429 && res.status < 500) return res;
      reason = `HTTP ${res.status}`;
    } catch (err) {
      reason = err instanceof Error ? err.message : String(err);
    }
    console.log(`fetch attempt failed (${reason}), retrying in ${wait / 1000}s`);
    await sleep(wait);
  }
  return attempt();
}
