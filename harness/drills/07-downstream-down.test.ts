import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as ankusa from "../ankusa.ts";
import { ids, poll, recover, sleep, start, stop, until } from "../drill.ts";
import { find, waitFor } from "../ledger.ts";
import { send, type SendResult } from "../provider.ts";
import { waitReady } from "../ready.ts";
import { record } from "../record.ts";
import * as restate from "../restate.ts";
import { current, currentName } from "../stacks.ts";

const stack = currentName();
const s = current();

// Whatever a drill stopped comes back, so the next drill starts from a running stack.
after(async () => {
  await start(stack, s.processingService).catch(() => undefined);
  await start(stack, "restate").catch(() => undefined);
});

const seen = (r: SendResult) => r.status ?? r.error;
const listening = s.processingService === "worker" ? "worker listening on 8080" : "restate-app listening on 9080";
const OPTS = { timeout: 420_000 };

/**
 * Picks this drill's own paused invocations of `service`: the ones that were not
 * already paused before it sent its hook, so a stale row from an earlier drill is
 * never mistaken for (or resumed as) this drill's.
 */
async function ownPaused(service: string): Promise<(p: restate.PausedInvocation) => boolean> {
  const stale = new Set((await restate.paused()).map((p) => p.id));
  return (p) => p.target_service_name === service && !stale.has(p.id);
}

/** The first of this drill's paused invocations, within 60 s; `undefined` when none paused. */
const pausedWithin60s = (mine: (p: restate.PausedInvocation) => boolean) =>
  poll(60_000, async () => (await restate.paused()).find(mine));

if (stack === "ankusa-only") {
  test("07 worker down: dead letter, then replay", OPTS, async () => {
    const { event, order } = ids("07");
    const before = (await ankusa.dlq()).total;
    await stop(stack, "worker");
    const r = await send(stack, { eventId: event, orderId: order });
    assert.equal(r.status, 201, `provider saw ${seen(r)}`);
    const dead = await until("a dead letter", 90_000, async () => {
      const d = await ankusa.dlq();
      return d.total - before >= 1 ? d : undefined;
    });
    const entry = dead.entries[0]!;
    await start(stack, "worker");
    const job = await ankusa.replayDlq("orders");
    await waitFor(order, "charge", 60_000);
    const final = await poll(60_000, async () => {
      const j = await ankusa.replay(job);
      return ["done", "cancelled", "failed"].includes(j.state) ? j : undefined;
    });
    await record("07-downstream-down", {
      ack_status: r.status,
      dlq_delta: dead.total - before,
      dlq_error_class: entry.error_class ?? null,
      dlq_reason: entry.reason ?? null,
      replay_state: final?.state ?? "not finished in 60 s",
      charged_after_replay: true,
    });
  });
} else if (stack === "restate-port") {
  test("07 worker down: the delivery pauses, then resume", OPTS, async () => {
    const { event, order } = ids("07");
    const mine = await ownPaused("Delivery");
    await stop(stack, "worker");
    const r = await send(stack, { eventId: event, orderId: order, mode: "call" });
    assert.equal(r.status, 200, `provider saw ${seen(r)}`);
    const row = await until("a paused Delivery invocation", 90_000, async () =>
      (await restate.paused()).find(mine),
    );
    const rec = await recover(stack, "worker", listening, mine);
    await waitFor(order, "charge", 60_000);
    await record("07-downstream-down", {
      ack_status: r.status,
      paused_service: row.target_service_name,
      paused_last_failure: row.last_failure ?? "(none recorded)",
      eager_resume_repaused: rec.repausedAfterEagerResume,
      resumed_after_listening: rec.resumed,
      charged_after_resume: true,
    });
  });
} else if (stack === "restate-only") {
  for (const mode of ["send", "call"] as const) {
    test(`07 handler down, provider uses ${mode}`, OPTS, async () => {
      const { event, order } = ids("07");
      const mine = await ownPaused("Webhooks");
      await stop(stack, "restate-app");
      const r = await send(stack, { eventId: event, orderId: order, mode, timeoutMs: mode === "call" ? 5000 : 15_000 });
      if (mode === "send") assert.equal(r.status, 202, `provider saw ${seen(r)}`);
      const row = await pausedWithin60s(mine);
      const rec = await recover(stack, "restate-app", listening, mine);
      await waitFor(order, "charge", 90_000);
      await record("07-downstream-down", {
        [`${mode}_provider_saw`]: seen(r),
        [`${mode}_paused_within_60s`]: row !== undefined,
        [`${mode}_paused_last_failure`]: row ? (row.last_failure ?? "(none recorded)") : null,
        [`${mode}_eager_resume_repaused`]: rec.repausedAfterEagerResume,
        [`${mode}_resumed_after_listening`]: rec.resumed,
        [`${mode}_charged_without_provider_resend`]: true,
      });
    });
  }
} else {
  test("07 handler down behind Ankusa", OPTS, async () => {
    const { event, order } = ids("07");
    const before = (await ankusa.dlq()).total;
    const mine = await ownPaused("AnkusaInbox");
    await stop(stack, "restate-app");
    const r = await send(stack, { eventId: event, orderId: order });
    assert.equal(r.status, 201, `provider saw ${seen(r)}`);
    await sleep(15_000);
    const dlqDelta = (await ankusa.dlq()).total - before;
    assert.equal(dlqDelta, 0, "Ankusa handed the hook to Restate, so nothing dead-lettered");
    const row = await pausedWithin60s(mine);
    const rec = await recover(stack, "restate-app", listening, mine);
    await waitFor(order, "charge", 90_000);
    await record("07-downstream-down", {
      handler_down_ack_status: r.status,
      handler_down_dlq_delta: dlqDelta,
      handler_down_paused_within_60s: row !== undefined,
      handler_down_paused_service: row?.target_service_name ?? null,
      handler_down_paused_last_failure: row ? (row.last_failure ?? "(none recorded)") : null,
      handler_down_eager_resume_repaused: rec.repausedAfterEagerResume,
      handler_down_resumed_after_listening: rec.resumed,
      handler_down_charged: true,
    });
  });

  test("07 Restate down behind Ankusa: dead letter, then replay", OPTS, async () => {
    const { event, order } = ids("07");
    const before = (await ankusa.dlq()).total;
    await stop(stack, "restate");
    const r = await send(stack, { eventId: event, orderId: order });
    assert.equal(r.status, 201, `provider saw ${seen(r)}`);
    const dead = await until("a dead letter", 90_000, async () => {
      const d = await ankusa.dlq();
      return d.total - before >= 1 ? d : undefined;
    });
    const entry = dead.entries[0]!;
    await start(stack, "restate");
    await waitReady(stack);
    const job = await ankusa.replayDlq("orders");
    await waitFor(order, "charge", 60_000);
    const reserve = await find(order, "reserve");
    assert.equal(reserve?.attempts, 1);
    const final = await poll(60_000, async () => {
      const j = await ankusa.replay(job);
      return ["done", "cancelled", "failed"].includes(j.state) ? j : undefined;
    });
    await record("07-downstream-down", {
      restate_down_ack_status: r.status,
      restate_down_dlq_delta: dead.total - before,
      restate_down_dlq_error_class: entry.error_class ?? null,
      restate_down_dlq_reason: entry.reason ?? null,
      restate_down_replay_state: final?.state ?? "not finished in 60 s",
      restate_down_reserve_attempts: reserve!.attempts,
    });
  });
}
