import assert from "node:assert/strict";
import { test } from "node:test";
import { is2xx } from "../drill.ts";
import { record } from "../record.ts";
import { currentName, PORTS } from "../stacks.ts";

const stack = currentName();

async function post(url: string, body: string, contentType = "application/json"): Promise<{ status: number | null; error: string | null }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": contentType }, body, signal: AbortSignal.timeout(5000) });
    await res.arrayBuffer();
    return { status: res.status, error: null };
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause;
    return { status: null, error: cause?.code ?? (e as Error).name };
  }
}

test("04 surface: what a stranger on the ingest port can reach", { timeout: 420_000 }, async () => {
  const ankusaIngest = `http://127.0.0.1:${PORTS.ankusaIngest}`;
  const restateIngress = `http://127.0.0.1:${PORTS.restateIngress}`;
  if (stack === "ankusa-only") {
    const r = await post(`${ankusaIngest}/v1/dlq`, "{}");
    await record("04-surface", { admin_path_on_ingest_port: r.status ?? r.error });
    return;
  }
  if (stack === "restate-port") {
    const r = await post(`${restateIngress}/restate/call/Delivery/deliver`, "{}");
    assert.ok(!is2xx(r.status), `private Delivery.deliver answered ${r.status}`);
    await record("04-surface", { private_handler_status: r.status ?? r.error });
    return;
  }
  if (stack === "restate-only") {
    const r = await post(`${restateIngress}/restate/call/Order/x/onPaid`, "{}");
    assert.ok(!is2xx(r.status), `private Order.onPaid answered ${r.status}`);
    await record("04-surface", { private_handler_status: r.status ?? r.error });
    return;
  }
  const ingress = await post(`${restateIngress}/restate/call/Order/x/onPaid`, "{}");
  assert.equal(ingress.status, null, "the Restate ingress is reachable from the host");
  const dlq = await post(`${ankusaIngest}/v1/dlq`, "{}");
  await record("04-surface", {
    restate_ingress_from_host: ingress.error,
    admin_path_on_ingest_port: dlq.status ?? dlq.error,
  });
});
