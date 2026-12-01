import { PORTS } from "./stacks.ts";

const base = `http://127.0.0.1:${PORTS.ledger}`;

export type Effect = {
  key: string;
  kind: "reserve" | "charge";
  orderId: string;
  via: string;
  attempts: number;
  firstAt: number;
  lastAt: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function reset(): Promise<void> {
  await fetch(`${base}/reset`, { method: "POST" });
}

export async function effects(orderId?: string): Promise<Effect[]> {
  const url = orderId === undefined ? `${base}/effects` : `${base}/effects?orderId=${encodeURIComponent(orderId)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return ((await res.json()) as { effects: Effect[] }).effects;
}

export async function armChaos(point: string, count: number): Promise<void> {
  await fetch(`${base}/chaos/arm`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ point, count }),
  });
}

/** Resolves the effect once it exists; rejects when it never does. */
export async function waitFor(orderId: string, kind: "reserve" | "charge", timeoutMs: number): Promise<Effect> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = (await effects(orderId).catch(() => [])).find((e) => e.kind === kind);
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`no ${kind} for ${orderId} after ${timeoutMs} ms`);
    await sleep(250);
  }
}

/** The effect, or `undefined` when none was recorded. */
export async function find(orderId: string, kind: "reserve" | "charge"): Promise<Effect | undefined> {
  return (await effects(orderId)).find((e) => e.kind === kind);
}
