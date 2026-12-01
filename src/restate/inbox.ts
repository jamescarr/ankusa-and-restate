import { InvalidSignatureError, MissingHookIdError, isTrusted, receiveDelivery } from "ankusa";
import * as restate from "@restatedev/restate-sdk";
import { env } from "../common/env.ts";
import { parseOrderEvent } from "../common/order-event.ts";
import { order } from "./order.ts";
import { RETENTION, RETRY } from "./retry.ts";

/**
 * The whole seam of the `together` stack. Ankusa's HTTP sink POSTs here (via
 * Restate's `send`); this handler checks the sink's signature with Ankusa's own
 * SDK, then forwards to a Restate virtual object under the idempotency key
 * Ankusa put in `x-ankusa-idempotency-key`.
 */
export const ankusaInbox = restate.service({
  name: "AnkusaInbox",
  handlers: {
    receive: restate.handlers.handler(
      { input: restate.serde.binary, accept: "*/*" },
      async (ctx: restate.Context, body: Uint8Array) => {
        let delivery;
        try {
          delivery = receiveDelivery({
            headers: Object.fromEntries(ctx.request().headers),
            body,
            secrets: [env("SINK_WHSEC")],
            now: Math.floor((await ctx.date.now()) / 1000),
            // Ankusa signed this delivery when it sent it; Restate may run the handler much later
            // (an outage, a pause until an operator resumes it). A 300 s window would turn a long
            // outage into terminal 401s, so the window is the idempotency retention instead: a
            // captured delivery older than that is refused, a younger one is deduplicated.
            toleranceSeconds: RETENTION.days * 24 * 3600,
          });
        } catch (e) {
          if (e instanceof InvalidSignatureError) {
            throw new restate.TerminalError("invalid signature: " + e.code, { errorCode: 401 });
          }
          if (e instanceof MissingHookIdError) {
            throw new restate.TerminalError("missing x-ankusa-id", { errorCode: 400 });
          }
          throw e;
        }
        if (!isTrusted(delivery)) throw new restate.TerminalError("unverified hook", { errorCode: 403 });
        const event = parseOrderEvent(body);
        if (!event) throw new restate.TerminalError("body is not an order event", { errorCode: 422 });
        const key = delivery.idempotencyKey ?? delivery.id;
        ctx.objectSendClient(order, event.order_id).onPaid(
          { event, idempotencyKey: key },
          restate.rpc.sendOpts({ idempotencyKey: key }),
        );
        return { id: delivery.id, status: "accepted" };
      },
    ),
  },
  options: { retryPolicy: RETRY },
});
