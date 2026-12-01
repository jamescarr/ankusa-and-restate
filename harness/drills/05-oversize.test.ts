import { test } from "node:test";
import { ids } from "../drill.ts";
import { waitFor } from "../ledger.ts";
import { send } from "../provider.ts";
import { record } from "../record.ts";
import { currentName } from "../stacks.ts";

const stack = currentName();

for (const mib of [2, 9]) {
  test(`05 oversize: a ${mib} MiB hook`, { timeout: 420_000 }, async () => {
    const { event, order } = ids("05");
    const r = await send(stack, { eventId: event, orderId: order, padBytes: mib * 1024 * 1024, timeoutMs: 30_000 });
    const charged = await waitFor(order, "charge", 30_000).then(
      () => true,
      () => false,
    );
    await record("05-oversize", {
      [`${mib}mib_status`]: r.status ?? r.error,
      [`${mib}mib_charge_within_30s`]: charged,
    });
  });
}
