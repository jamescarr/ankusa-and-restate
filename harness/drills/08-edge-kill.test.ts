import assert from "node:assert/strict";
import { test } from "node:test";
import { compose } from "../compose.ts";
import { ids, sleep } from "../drill.ts";
import { effects } from "../ledger.ts";
import { sendUntilAcked } from "../provider.ts";
import { record } from "../record.ts";
import { current, currentName } from "../stacks.ts";

const stack = currentName();
const s = current();
const HOOKS = 200;
const PARALLEL = 8;
const KILL_AFTER_ACKS = 50;

test("08 edge killed under load: every acked hook is processed", { timeout: 420_000 }, async () => {
  const started = Date.now();
  const made = Array.from({ length: HOOKS }, () => ids("08"));
  let next = 0;
  let acks = 0;
  let resends = 0;
  let killed: Promise<void> | undefined;

  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= made.length) return;
      const m = made[i]!;
      const r = await sendUntilAcked(stack, { eventId: m.event, orderId: m.order }, 120_000);
      resends += r.attempts - 1;
      acks += 1;
      if (acks === KILL_AFTER_ACKS && killed === undefined) {
        killed = (async () => {
          await compose(stack, "kill", "-s", "KILL", s.edgeService);
          await sleep(2000);
          await compose(stack, "start", s.edgeService);
        })();
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await killed;

  const deadline = Date.now() + 180_000;
  const orders = new Set(made.map((m) => m.order));
  let charged = new Set<string>();
  while (Date.now() < deadline) {
    charged = new Set((await effects().catch(() => [])).filter((e) => e.kind === "charge" && orders.has(e.orderId)).map((e) => e.orderId));
    if (charged.size === HOOKS) break;
    await sleep(1000);
  }
  const all = (await effects()).filter((e) => orders.has(e.orderId));
  const maxReserveAttempts = Math.max(0, ...all.filter((e) => e.kind === "reserve").map((e) => e.attempts));
  const redone = new Set(all.filter((e) => e.attempts > 1).map((e) => e.orderId)).size;
  await record("08-edge-kill", {
    orders_charged: `${charged.size} of ${HOOKS}`,
    provider_resends: resends,
    max_reserve_attempts: maxReserveAttempts,
    orders_with_any_attempts_over_1: redone,
    elapsed_ms: Date.now() - started,
  });
  assert.equal(charged.size, HOOKS, `${HOOKS - charged.size} orders never charged`);
});
