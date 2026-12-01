import { env } from "./env.ts";
import type { OrderEvent } from "./order-event.ts";

export type Via = "worker" | "restate";
export type Step = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

async function post(path: string, body: unknown): Promise<Response> {
  return await fetch(`${env("LEDGER_URL")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
}

/** Record one side effect. The ledger counts how many times each key is applied. */
export async function effect(e: { key: string; kind: "reserve" | "charge"; orderId: string; via: Via }): Promise<void> {
  const res = await post("/effects", e);
  if (!res.ok) throw new Error(`ledger answered ${res.status}`);
}

/** A drill arms a chaos point; the process that takes it dies, the way a crash would. */
export async function chaos(point: string): Promise<void> {
  const res = await post("/chaos/take", { point });
  if (!res.ok) throw new Error(`ledger answered ${res.status}`);
  const answer = (await res.json()) as { fire?: boolean };
  if (answer.fire === true) process.exit(1);
}

/**
 * The business logic both executors share: reserve, a possible crash, charge.
 * The plain worker passes a `step` that just runs the function; the Restate
 * handler passes `ctx.run`, which journals each result.
 */
export async function processOrder(key: string, event: OrderEvent, via: Via, step: Step): Promise<void> {
  await step("reserve", () => effect({ key: `${key}:reserve`, kind: "reserve", orderId: event.order_id, via }));
  await step("chaos:after-reserve", () => chaos("after-reserve"));
  await step("charge", () => effect({ key: `${key}:charge`, kind: "charge", orderId: event.order_id, via }));
}
