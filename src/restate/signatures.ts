import { createHmac, timingSafeEqual } from "node:crypto";

/** `whsec_` prefix: the rest is base64. Anything else is used as its own UTF-8 bytes (Ankusa's rule). */
export function secretBytes(secret: string): Buffer {
  return secret.startsWith("whsec_") ? Buffer.from(secret.slice("whsec_".length), "base64") : Buffer.from(secret, "utf8");
}

export function signStandardWebhooks(secret: string, id: string, timestampSeconds: number, body: Uint8Array): string {
  const mac = createHmac("sha256", secretBytes(secret))
    .update(`${id}.${timestampSeconds}.`)
    .update(body)
    .digest("base64");
  return `v1,${mac}`;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Hand-written so the timestamp check can take a journaled clock (`nowMs`). */
export function verifyStandardWebhooks(
  secret: string,
  body: Uint8Array,
  headers: ReadonlyMap<string, string>,
  nowMs: number,
  toleranceSeconds = 300,
): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sig = headers.get("webhook-signature");
  if (!id || !ts || !sig) return false;
  if (!/^\d+$/.test(ts)) return false;
  const timestamp = Number(ts);
  if (Math.abs(nowMs / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = signStandardWebhooks(secret, id, timestamp, body);
  return sig.split(" ").some((entry) => safeEqual(entry, expected));
}

export function verifyGitHub(secret: string, body: Uint8Array, header: string | undefined): boolean {
  if (!header) return false;
  const expected = "sha256=" + createHmac("sha256", Buffer.from(secret, "utf8")).update(body).digest("hex");
  return safeEqual(header, expected);
}
