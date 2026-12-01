import assert from "node:assert/strict";
import { test } from "node:test";
import { ackStatus, bodyShape, ids } from "../drill.ts";
import { find, waitFor } from "../ledger.ts";
import { send } from "../provider.ts";
import { record } from "../record.ts";
import { currentName } from "../stacks.ts";

const stack = currentName();

for (const source of ["orders", "github"] as const) {
  test(`01 happy path, source ${source}`, { timeout: 420_000 }, async () => {
    const { event, order } = ids("01");
    const started = Date.now();
    const r = await send(stack, { source, eventId: event, orderId: order });
    assert.equal(r.status, ackStatus(stack), `provider saw ${r.status ?? r.error}: ${r.body}`);
    await waitFor(order, "charge", 20_000);
    const ms = Date.now() - started;
    const reserve = await find(order, "reserve");
    const charge = await find(order, "charge");
    assert.equal(reserve?.attempts, 1);
    assert.equal(charge?.attempts, 1);
    await record("01-happy", {
      [`${source}_status`]: r.status,
      [`${source}_response_keys`]: bodyShape(r.body),
      [`${source}_ms_to_charge`]: ms,
    });
  });
}
