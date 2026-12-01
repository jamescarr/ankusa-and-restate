import { createServer } from "node:http";
import { InvalidSignatureError, MissingHookIdError, receiveDelivery } from "ankusa";
import { env } from "../common/env.ts";
import { processOrder } from "../common/ledger-client.ts";
import { parseOrderEvent } from "../common/order-event.ts";

/** The receiver of Ankusa's HTTP-sink contract: verify, parse, do the work, answer 200. */
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://worker");
  const answer = (status: number, body?: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  if (req.method === "GET" && url.pathname === "/health") return answer(200);
  if (req.method !== "POST" || url.pathname !== "/hooks") return answer(404);
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const delivery = receiveDelivery({ headers: req.headers, body, secrets: [env("SINK_WHSEC")] });
    const event = parseOrderEvent(body);
    if (!event) return answer(422);
    await processOrder(delivery.idempotencyKey ?? delivery.id, event, "worker", (_name, fn) => fn());
    return answer(200, { ok: true });
  } catch (e) {
    if (e instanceof InvalidSignatureError) return answer(401);
    if (e instanceof MissingHookIdError) return answer(400);
    console.error("worker failed:", e);
    return answer(503);
  }
}).listen(8080, () => console.log("worker listening on 8080"));
