import { createHash } from "node:crypto";
import * as restate from "@restatedev/restate-sdk";
import type { Hook } from "./hook.ts";
import { RETENTION, RETRY } from "./retry.ts";
import { signStandardWebhooks } from "./signatures.ts";
import { sinks } from "./sources.ts";

const PERMANENT = new Set([400, 401, 403, 404, 410, 413, 422, 451]);

/**
 * The port of Ankusa's HTTP sink: it emits Ankusa's delivery contract, so the
 * same worker runs behind either edge. One `ctx.run`, no run-level retry
 * options: a failure is retried by the invocation policy, and the sixth failure
 * pauses the invocation, which an operator resumes.
 */
export const delivery = restate.service({
  name: "Delivery",
  handlers: {
    deliver: async (ctx: restate.Context, input: { hook: Hook; sink: number }) => {
      const sink = sinks()[input.sink];
      if (!sink || sink.kind !== "http") throw new restate.TerminalError("sink gone", { errorCode: 410 });
      const { hook } = input;
      await ctx.run("post", async () => {
        const body = Buffer.from(hook.bodyBase64, "base64");
        const ts = Math.floor(Date.now() / 1000);
        const headers: Record<string, string> = {
          "content-type": hook.contentType,
          "x-ankusa-id": hook.id,
          "x-ankusa-source": hook.source,
          "x-ankusa-idempotency-key": hook.idempotencyKey,
          "x-ankusa-verification": "ok",
          "x-ankusa-received-at": String(hook.receivedAt),
          "x-ankusa-body-sha256": createHash("sha256").update(body).digest("hex"),
          "webhook-id": hook.id,
          "webhook-timestamp": String(ts),
          "webhook-signature": signStandardWebhooks(sink.secret, hook.id, ts, body),
        };
        if (hook.dedupeKey) headers["x-ankusa-dedupe-key"] = hook.dedupeKey;
        const res = await fetch(sink.url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.any([AbortSignal.timeout(5000), ctx.request().attemptCompletedSignal]),
        });
        const status = res.status;
        await res.arrayBuffer().catch(() => undefined);
        if (status >= 200 && status < 300) return;
        if (PERMANENT.has(status)) {
          throw new restate.TerminalError(`sink answered ${status}`, { errorCode: status });
        }
        if (status === 408 || status === 429 || status >= 500) {
          const retryAfter = Number(res.headers.get("retry-after"));
          if (Number.isFinite(retryAfter) && retryAfter > 0) {
            throw new restate.RetryableError(`sink answered ${status}`, {
              retryAfter: { seconds: Math.min(retryAfter, 3600) },
            });
          }
        }
        throw new Error(`sink answered ${status}`);
      });
    },
  },
  options: { ingressPrivate: true, retryPolicy: RETRY, idempotencyRetention: RETENTION, journalRetention: RETENTION },
});
