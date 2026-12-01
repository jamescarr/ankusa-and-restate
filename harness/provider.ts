import { createHmac, randomBytes } from "node:crypto";
import { Webhook } from "standardwebhooks";
import { loadDemoEnv } from "./secrets.ts";
import { PORTS, STACKS, type StackName } from "./stacks.ts";

export type SendOptions = {
  source?: "orders" | "github";
  eventId: string;
  orderId: string;
  amount?: number;
  forge?: boolean;
  mode?: "call" | "send";
  padBytes?: number;
  timeoutMs?: number;
};

export type SendResult = { status: number | null; body: string; error: string | null; ms: number };

/** One fake provider delivery, signed the way the source's scheme says (or forged with a random secret). */
export async function send(stack: StackName, opts: SendOptions): Promise<SendResult> {
  const { source = "orders", eventId, orderId, amount = 1200, forge = false, mode = "call", padBytes = 0, timeoutMs = 5000 } = opts;
  const secrets = loadDemoEnv();
  const edge = STACKS[stack].edge;
  const url =
    edge === "ankusa"
      ? `http://127.0.0.1:${PORTS.ankusaIngest}/webhooks/${source}`
      : `http://127.0.0.1:${PORTS.restateIngress}/restate/${mode}/Webhooks/${source}`;
  const payload: Record<string, unknown> = { id: eventId, type: "order.paid", order_id: orderId, amount };
  if (padBytes > 0) payload.pad = "x".repeat(padBytes);
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (source === "orders") {
    const secret = forge ? "whsec_" + randomBytes(24).toString("base64") : secrets.PROVIDER_WHSEC!;
    const now = new Date();
    headers["webhook-id"] = eventId;
    headers["webhook-timestamp"] = String(Math.floor(now.getTime() / 1000));
    headers["webhook-signature"] = new Webhook(secret).sign(eventId, now, body);
  } else {
    const secret = forge ? randomBytes(24).toString("hex") : secrets.GITHUB_SECRET!;
    headers["x-github-delivery"] = eventId;
    headers["x-github-event"] = "order.paid";
    headers["x-hub-signature-256"] = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  }
  const started = Date.now();
  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, body: await res.text(), error: null, ms: Date.now() - started };
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause;
    return { status: null, body: "", error: cause?.code ?? (e as Error).name, ms: Date.now() - started };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a provider does: resend the same event (re-signed) until something acknowledges it. */
export async function sendUntilAcked(
  stack: StackName,
  opts: SendOptions,
  deadlineMs: number,
): Promise<{ attempts: number; status: number }> {
  const deadline = Date.now() + deadlineMs;
  let attempts = 0;
  for (;;) {
    attempts += 1;
    const r = await send(stack, opts);
    const retryable = r.status === null || r.status === 408 || r.status === 429 || r.status >= 500;
    if (r.status !== null && !retryable) return { attempts, status: r.status };
    if (Date.now() > deadline) throw new Error(`no ack for ${opts.eventId} after ${deadlineMs} ms (${attempts} attempts)`);
    await sleep(250);
  }
}
