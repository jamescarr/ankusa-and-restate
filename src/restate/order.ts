import * as restate from "@restatedev/restate-sdk";
import { processOrder } from "../common/ledger-client.ts";
import type { OrderEvent } from "../common/order-event.ts";
import { RETENTION, RETRY } from "./retry.ts";

/** One virtual object per order id: calls for one order run serially, in arrival order. */
export const order = restate.object({
  name: "Order",
  handlers: {
    onPaid: async (ctx: restate.ObjectContext, input: { event: OrderEvent; idempotencyKey: string }) => {
      ctx.set("status", "processing");
      await processOrder(input.idempotencyKey, input.event, "restate", async (name, fn) => await ctx.run(name, fn));
      ctx.set("status", "charged");
    },
  },
  options: { ingressPrivate: true, retryPolicy: RETRY, idempotencyRetention: RETENTION },
});
