import { randomBytes } from "node:crypto";
import { compose } from "./compose.ts";
import * as restate from "./restate.ts";
import { STACKS, type StackName } from "./stacks.ts";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const rand = () => randomBytes(3).toString("hex");

/** Fresh ids for one drill: `evt_<nn>_<6 random>`, `ord_<nn>_<6 random>`. */
export function ids(nn: string): { event: string; order: string } {
  return { event: `evt_${nn}_${rand()}`, order: `ord_${nn}_${rand()}` };
}

/** What the provider sees when the edge has accepted a hook: Ankusa answers 201, a Restate `call` answers 200. */
export function ackStatus(stack: StackName): number {
  return STACKS[stack].edge === "ankusa" ? 201 : 200;
}

export const is2xx = (status: number | null): boolean => status !== null && status >= 200 && status < 300;

/** Poll until `probe` returns something other than `undefined`; `undefined` when `timeoutMs` passes first. */
export async function poll<T>(timeoutMs: number, probe: () => Promise<T | undefined>, intervalMs = 500): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await probe();
      if (value !== undefined) return value;
    } catch {
      // a service that is down is not an answer yet
    }
    if (Date.now() > deadline) return undefined;
    await sleep(intervalMs);
  }
}

/** Like `poll`, but a timeout is a failure named `what`. */
export async function until<T>(what: string, timeoutMs: number, probe: () => Promise<T | undefined>, intervalMs = 500): Promise<T> {
  const value = await poll(timeoutMs, probe, intervalMs);
  if (value === undefined) throw new Error(`${what}: not seen after ${timeoutMs} ms`);
  return value;
}

export async function stop(stack: StackName, service: string): Promise<void> {
  await compose(stack, "stop", service);
}

export async function start(stack: StackName, service: string): Promise<void> {
  await compose(stack, "start", service);
}

/** `{"id":..}` -> `id`: the shape of a JSON body, without the random values. */
export function bodyShape(body: string): string {
  try {
    const v = JSON.parse(body) as unknown;
    return typeof v === "object" && v !== null ? Object.keys(v).join(",") : String(v);
  } catch {
    return body.slice(0, 80);
  }
}

/** `401x20` or `201x3,200x1`: how often each status appeared. */
export function statusSummary(statuses: (number | string | null)[]): string {
  const counts = new Map<string, number>();
  for (const s of statuses) counts.set(String(s), (counts.get(String(s)) ?? 0) + 1);
  return [...counts].map(([s, n]) => `${s}x${n}`).join(",");
}

/** Resume the paused invocations `mine` picks; how many there were. */
export async function resumeMine(mine: (p: restate.PausedInvocation) => boolean): Promise<number> {
  const rows = (await restate.paused()).filter(mine);
  for (const row of rows) await restate.resume(row.id);
  return rows.length;
}

/** How often `line` appears in a service's whole log, across restarts: a count, so no clock is involved. */
async function logCount(stack: StackName, service: string, line: string): Promise<number> {
  return (await compose(stack, "logs", "--no-log-prefix", service)).split(line).length - 1;
}

/**
 * Bring a stopped service back and get this drill's paused invocations (`mine`)
 * running again, the way an eager operator would: resume the moment the
 * container starts, then again once the service is listening.
 * `repausedAfterEagerResume` records whether the first resume was wasted because
 * it ran before the endpoint was up.
 */
export async function recover(
  stack: StackName,
  service: string,
  listeningLine: string,
  mine: (p: restate.PausedInvocation) => boolean,
): Promise<{ eagerResumed: number; repausedAfterEagerResume: boolean; resumed: number }> {
  const listeningBefore = await logCount(stack, service, listeningLine);
  await start(stack, service);
  const eagerResumed = await resumeMine(mine);
  await sleep(5000);
  const repausedAfterEagerResume = eagerResumed > 0 && (await restate.paused()).filter(mine).length > 0;
  await until(`${service} listening`, 60_000, async () =>
    (await logCount(stack, service, listeningLine)) > listeningBefore ? true : undefined,
  );
  const resumed = await resumeMine(mine);
  return { eagerResumed, repausedAfterEagerResume, resumed };
}
