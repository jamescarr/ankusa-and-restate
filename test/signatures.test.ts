import assert from "node:assert/strict";
import { test } from "node:test";
import { Webhook } from "standardwebhooks";
import { signStandardWebhooks, verifyGitHub, verifyStandardWebhooks } from "../src/restate/signatures.ts";

const SECRET = "whsec_" + Buffer.from("0123456789abcdef01234567").toString("base64");
const enc = (s: string) => new TextEncoder().encode(s);
const headersOf = (id: string, ts: number, sig: string) =>
  new Map([
    ["webhook-id", id],
    ["webhook-timestamp", String(ts)],
    ["webhook-signature", sig],
  ]);

test("GitHub: the documented vector verifies, a changed byte or a missing header does not", () => {
  const secret = "It's a Secret to Everybody";
  const header = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";
  assert.equal(verifyGitHub(secret, enc("Hello, World!"), header), true);
  assert.equal(verifyGitHub(secret, enc("Hello, World?"), header), false);
  assert.equal(verifyGitHub(secret, enc("Hello, World!"), undefined), false);
  assert.equal(verifyGitHub("another secret", enc("Hello, World!"), header), false);
});

test("Standard Webhooks: a signature from the reference library passes our verifier", () => {
  const body = JSON.stringify({ id: "evt_1", type: "order.paid" });
  const now = new Date();
  const sig = new Webhook(SECRET).sign("msg_1", now, body);
  const ok = verifyStandardWebhooks(SECRET, enc(body), headersOf("msg_1", Math.floor(now.getTime() / 1000), sig), now.getTime());
  assert.equal(ok, true);
});

test("Standard Webhooks: a signature from our signer passes the reference library", () => {
  const body = JSON.stringify({ id: "evt_2", type: "order.paid" });
  const ts = Math.floor(Date.now() / 1000);
  const sig = signStandardWebhooks(SECRET, "msg_2", ts, enc(body));
  const verified = new Webhook(SECRET).verify(body, {
    "webhook-id": "msg_2",
    "webhook-timestamp": String(ts),
    "webhook-signature": sig,
  });
  assert.deepEqual(verified, { id: "evt_2", type: "order.paid" });
});

test("Standard Webhooks: tampered body, wrong secret and missing headers fail", () => {
  const body = enc('{"id":"evt_3"}');
  const ts = 1_700_000_000;
  const sig = signStandardWebhooks(SECRET, "msg_3", ts, body);
  const now = ts * 1000;
  assert.equal(verifyStandardWebhooks(SECRET, body, headersOf("msg_3", ts, sig), now), true);
  assert.equal(verifyStandardWebhooks(SECRET, enc('{"id":"evt_4"}'), headersOf("msg_3", ts, sig), now), false);
  const other = "whsec_" + Buffer.from("another-secret-24-bytes!").toString("base64");
  assert.equal(verifyStandardWebhooks(other, body, headersOf("msg_3", ts, sig), now), false);
  assert.equal(verifyStandardWebhooks(SECRET, body, new Map(), now), false);
  assert.equal(verifyStandardWebhooks(SECRET, body, headersOf("msg_3", ts, ""), now), false);
  assert.equal(verifyStandardWebhooks(SECRET, body, new Map([...headersOf("msg_3", ts, sig)].map(([k, v]) => [k, k === "webhook-timestamp" ? "1.7e9" : v])), now), false);
});

test("Standard Webhooks: 301 s old fails, 299 s old passes, in both directions", () => {
  const body = enc("{}");
  const ts = 1_700_000_000;
  const sig = signStandardWebhooks(SECRET, "msg_5", ts, body);
  const h = headersOf("msg_5", ts, sig);
  assert.equal(verifyStandardWebhooks(SECRET, body, h, (ts + 301) * 1000), false);
  assert.equal(verifyStandardWebhooks(SECRET, body, h, (ts + 299) * 1000), true);
  assert.equal(verifyStandardWebhooks(SECRET, body, h, (ts - 301) * 1000), false);
  assert.equal(verifyStandardWebhooks(SECRET, body, h, (ts - 299) * 1000), true);
});

test("Standard Webhooks: one wrong and one right entry in the header passes", () => {
  const body = enc("{}");
  const ts = 1_700_000_000;
  const good = signStandardWebhooks(SECRET, "msg_6", ts, body);
  const bad = signStandardWebhooks(SECRET, "msg_other", ts, body);
  assert.equal(verifyStandardWebhooks(SECRET, body, headersOf("msg_6", ts, `${bad} ${good}`), ts * 1000), true);
  assert.equal(verifyStandardWebhooks(SECRET, body, headersOf("msg_6", ts, `${good} ${bad}`), ts * 1000), true);
  assert.equal(verifyStandardWebhooks(SECRET, body, headersOf("msg_6", ts, `${bad} v1,AAAA`), ts * 1000), false);
});
