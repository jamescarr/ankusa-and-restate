import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, is2xx } from "../drill.ts";
import { armChaos, find, waitFor } from "../ledger.ts";
import { send } from "../provider.ts";
import { record } from "../record.ts";
import { current, currentName } from "../stacks.ts";

const stack = currentName();

test("06 crash between reserve and charge", { timeout: 420_000 }, async () => {
  const { event, order } = ids("06");
  await armChaos("after-reserve", 1);
  const started = Date.now();
  const r = await send(stack, { eventId: event, orderId: order });
  assert.ok(is2xx(r.status), `provider saw ${r.status ?? r.error}: ${r.body}`);
  await waitFor(order, "charge", 60_000);
  const ms = Date.now() - started;
  const reserve = await find(order, "reserve");
  const charge = await find(order, "charge");
  const expected = current().processing === "worker" ? 2 : 1;
  assert.equal(reserve?.attempts, expected, "reserve attempts");
  assert.equal(charge?.attempts, 1, "charge attempts");
  await record("06-crash-between-steps", {
    reserve_attempts: reserve!.attempts,
    charge_attempts: charge!.attempts,
    ms_to_charge: ms,
  });
});
