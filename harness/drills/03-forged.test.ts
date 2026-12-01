import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, poll, sleep, statusSummary } from "../drill.ts";
import { effects } from "../ledger.ts";
import { send } from "../provider.ts";
import { record } from "../record.ts";
import { currentName, STACKS } from "../stacks.ts";
import * as ankusa from "../ankusa.ts";
import * as restate from "../restate.ts";

const stack = currentName();
const edge = STACKS[stack].edge;
const COUNT = 20;

/** The summed value of Prometheus sample lines (`name{labels} value`). */
const sum = (lines: string[]): number => lines.reduce((n, l) => n + Number(l.slice(l.lastIndexOf(" ") + 1)), 0);

async function forged(mode: "call" | "send") {
  const made = Array.from({ length: COUNT }, () => ids("03"));
  const results = await Promise.all(
    made.map((m) => send(stack, { eventId: m.event, orderId: m.order, forge: true, mode })),
  );
  return { orders: made.map((m) => m.order), statuses: results.map((r) => r.status ?? r.error) };
}

async function noEffects(orders: string[]): Promise<void> {
  const seen = new Set((await effects()).map((e) => e.orderId));
  for (const o of orders) assert.ok(!seen.has(o), `forged order ${o} reached the worker`);
}

test("03 forged hooks: twenty with a wrong secret", { timeout: 420_000 }, async () => {
  if (edge === "ankusa") {
    // The gauges refresh on an interval and are absent on a fresh node: wait for one before the batch.
    const gaugeBefore = await poll(30_000, async () => {
      const lines = await ankusa.metricLines("ankusa_store_hooks");
      return lines.length > 0 ? lines : undefined;
    });
    const before = {
      dlq: (await ankusa.dlq()).total,
      quarantine: await ankusa.quarantineCount(),
      storeHooks: gaugeBefore ? sum(gaugeBefore) : null,
      rejected: sum((await ankusa.metricLines("ankusa_ingest_requests_total")).filter((l) => l.includes('outcome="rejected"'))),
    };
    const batch = await forged("call");
    for (const s of batch.statuses) assert.equal(s, 401);
    await sleep(5000);
    await noEffects(batch.orders);
    await sleep(11_000); // look again 16 s after the batch, past a gauge refresh
    const storeAfter = await ankusa.metricLines("ankusa_store_hooks");
    const after = {
      dlq: (await ankusa.dlq()).total,
      quarantine: await ankusa.quarantineCount(),
      storeHooks: storeAfter.length > 0 ? sum(storeAfter) : null,
      rejected: sum((await ankusa.metricLines("ankusa_ingest_requests_total")).filter((l) => l.includes('outcome="rejected"'))),
    };
    await record("03-forged", {
      statuses: statusSummary(batch.statuses),
      dlq_delta: after.dlq - before.dlq,
      quarantine_before: before.quarantine,
      quarantine_after: after.quarantine,
      ingest_rejected_delta: after.rejected - before.rejected,
      store_hooks_before: before.storeHooks,
      store_hooks_after: after.storeHooks,
    });
    return;
  }

  const failedBefore = await restate.failedCount("Webhooks", "orders");
  const viaCall = await forged("call");
  for (const s of viaCall.statuses) assert.equal(s, 401);
  await sleep(1000);
  const failedAfterCall = await restate.failedCount("Webhooks", "orders");

  const viaSend = await forged("send");
  await sleep(5000);
  const failedAfterSend = await restate.failedCount("Webhooks", "orders");
  await noEffects([...viaCall.orders, ...viaSend.orders]);
  await record("03-forged", {
    statuses_call: statusSummary(viaCall.statuses),
    statuses_send: statusSummary(viaSend.statuses),
    failed_after_call: failedAfterCall - failedBefore,
    failed_after_send: failedAfterSend - failedAfterCall,
  });
});
