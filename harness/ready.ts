import * as restate from "./restate.ts";
import { PORTS, STACKS, type StackName } from "./stacks.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ok(check: () => Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch {
    return false;
  }
}

async function ready(stack: StackName): Promise<boolean> {
  const s = STACKS[stack];
  const ledger = await ok(async () => (await fetch(`http://127.0.0.1:${PORTS.ledger}/health`, { signal: AbortSignal.timeout(3000) })).status === 200);
  if (!ledger) return false;
  if (s.edge === "ankusa") {
    const edge = await ok(async () => (await fetch(`http://127.0.0.1:${PORTS.ankusaIngest}/ready`, { signal: AbortSignal.timeout(3000) })).status === 200);
    if (!edge) return false;
  }
  if (s.restateServices.length > 0) {
    return await ok(async () => {
      const names = await restate.serviceNames();
      return s.restateServices.every((n) => names.includes(n));
    });
  }
  return true;
}

/**
 * Signed hooks carry a timestamp that every verifier checks against its own
 * clock (300 s tolerance). A Docker VM that was suspended keeps a stale clock
 * until it is told otherwise, and every hook then fails as `401`: say so here.
 */
async function assertClockInSync(): Promise<void> {
  const res = await fetch(`http://127.0.0.1:${PORTS.ledger}/health`, { signal: AbortSignal.timeout(3000) });
  const date = res.headers.get("date");
  if (!date) return;
  const skewSeconds = Math.round((Date.parse(date) - Date.now()) / 1000);
  if (Math.abs(skewSeconds) > 30) {
    throw new Error(
      `the Docker VM clock is ${skewSeconds} s off the host: signed hooks would fail their timestamp check. ` +
        'Resync it with: docker run --rm --privileged alpine date -s "@$(date +%s)"',
    );
  }
}

/** Poll every 500 ms for at most 120 s. Compose's `--wait` is not used: the one-shot `register` container exits. */
export async function waitReady(stack: StackName): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (!(await ready(stack))) {
    if (Date.now() > deadline) throw new Error(`stack ${stack} not ready after 120 s`);
    await sleep(500);
  }
  await assertClockInSync();
}
