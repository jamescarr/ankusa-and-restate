import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, is2xx, sleep } from "../drill.ts";
import { find, waitFor } from "../ledger.ts";
import { send, type SendResult } from "../provider.ts";
import { record } from "../record.ts";
import { currentName } from "../stacks.ts";

const stack = currentName();

function summarize(results: SendResult[]): { distinctIds: number; anyDuplicate: boolean } {
  const idsSeen = new Set<string>();
  let anyDuplicate = false;
  for (const r of results) {
    try {
      const body = JSON.parse(r.body) as { id?: string; duplicate?: boolean };
      if (body.id) idsSeen.add(body.id);
      if (body.duplicate === true) anyDuplicate = true;
    } catch {
      // not JSON: counted as no id
    }
  }
  return { distinctIds: idsSeen.size, anyDuplicate };
}

test("02 provider retries: the same event three times in sequence, then five at once", { timeout: 420_000 }, async () => {
  const sequential = ids("02");
  const seq: SendResult[] = [];
  for (let i = 0; i < 3; i++) seq.push(await send(stack, { eventId: sequential.event, orderId: sequential.order }));
  for (const r of seq) assert.ok(is2xx(r.status), `sequential send answered ${r.status ?? r.error}: ${r.body}`);

  const concurrent = ids("02");
  const par = await Promise.all(
    Array.from({ length: 5 }, () => send(stack, { eventId: concurrent.event, orderId: concurrent.order })),
  );
  for (const r of par) assert.ok(is2xx(r.status), `concurrent send answered ${r.status ?? r.error}: ${r.body}`);

  for (const o of [sequential.order, concurrent.order]) await waitFor(o, "charge", 30_000);
  await sleep(3000);
  const attempts: number[] = [];
  for (const o of [sequential.order, concurrent.order]) {
    const reserve = await find(o, "reserve");
    const charge = await find(o, "charge");
    assert.equal(reserve?.attempts, 1, `reserve attempts for ${o}`);
    assert.equal(charge?.attempts, 1, `charge attempts for ${o}`);
    attempts.push(reserve!.attempts, charge!.attempts);
  }
  const a = summarize(seq);
  const b = summarize(par);
  await record("02-provider-retry", {
    sequential_distinct_response_ids: a.distinctIds,
    sequential_any_duplicate_flag: a.anyDuplicate,
    concurrent_distinct_response_ids: b.distinctIds,
    concurrent_any_duplicate_flag: b.anyDuplicate,
    effect_attempts_after_8_sends: attempts.join(","),
  });
});
