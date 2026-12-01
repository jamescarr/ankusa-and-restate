import { createHash } from "node:crypto";
import * as restate from "@restatedev/restate-sdk";
import { parseOrderEvent } from "../common/order-event.ts";
import { delivery } from "./delivery.ts";
import type { Hook } from "./hook.ts";
import { order } from "./order.ts";
import { RETENTION, RETRY } from "./retry.ts";
import { SOURCES, sinks, type Source } from "./sources.ts";

/**
 * The Restate edge: the provider's POST is the invocation. Restate records the
 * call (and the headers) before this handler runs; the handler verifies, derives
 * the dedupe key, and forwards. The body is never parsed before it is verified.
 */
const receive = (source: Source) =>
  restate.handlers.handler(
    { input: restate.serde.binary, accept: "*/*" },
    async (ctx: restate.Context, body: Uint8Array) => {
      const headers = ctx.request().headers;
      const now = await ctx.date.now(); // journaled: a retry judges the timestamp against the same clock
      if (!source.verify(body, headers, now)) {
        throw new restate.TerminalError("invalid signature", { errorCode: 401 });
      }
      const dedupeKey = source.dedupeKey(headers);
      const id = dedupeKey
        ? "hk_" + createHash("sha256").update(`${source.id}:${dedupeKey}`).digest("hex").slice(0, 24)
        : "hk_" + ctx.rand.uuidv4();
      const hook: Hook = {
        id,
        source: source.id,
        dedupeKey,
        idempotencyKey: dedupeKey ? `default:${source.id}:${dedupeKey}` : id,
        contentType: headers.get("content-type") ?? "application/octet-stream",
        receivedAt: now,
        bodyBase64: Buffer.from(body).toString("base64"),
      };
      sinks().forEach((sink, i) => {
        if (sink.kind === "http") {
          ctx.serviceSendClient(delivery).deliver(
            { hook, sink: i },
            restate.rpc.sendOpts({ idempotencyKey: `${hook.idempotencyKey}:${i}` }),
          );
        } else {
          const event = parseOrderEvent(body);
          if (!event) throw new restate.TerminalError("body is not an order event", { errorCode: 422 });
          ctx.objectSendClient(order, event.order_id).onPaid(
            { event, idempotencyKey: hook.idempotencyKey },
            restate.rpc.sendOpts({ idempotencyKey: hook.idempotencyKey }),
          );
        }
      });
      return { id: hook.id, status: "accepted" };
    },
  );

export const webhooks = restate.service({
  name: "Webhooks",
  handlers: { orders: receive(SOURCES.orders), github: receive(SOURCES.github) },
  options: { retryPolicy: RETRY, idempotencyRetention: RETENTION },
});
