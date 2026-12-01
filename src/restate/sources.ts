import { env } from "../common/env.ts";
import { verifyGitHub, verifyStandardWebhooks } from "./signatures.ts";

export type Source = {
  id: "orders" | "github";
  verify(body: Uint8Array, headers: ReadonlyMap<string, string>, nowMs: number): boolean;
  dedupeKey(headers: ReadonlyMap<string, string>): string | null;
};

export const SOURCES: { orders: Source; github: Source } = {
  orders: {
    id: "orders",
    verify: (body, headers, nowMs) => verifyStandardWebhooks(env("PROVIDER_WHSEC"), body, headers, nowMs),
    dedupeKey: (headers) => headers.get("webhook-id") ?? null,
  },
  github: {
    id: "github",
    verify: (body, headers) => verifyGitHub(env("GITHUB_SECRET"), body, headers.get("x-hub-signature-256")),
    dedupeKey: (headers) => headers.get("x-github-delivery") ?? null,
  },
};

export type Sink = { kind: "http"; url: string; secret: string } | { kind: "order" };

/** Where a hook goes after the edge accepts it. Read at call time: one image serves several stacks. */
export function sinks(): Sink[] {
  const kind = env("SINK");
  if (kind === "http") return [{ kind: "http", url: env("WORKER_URL"), secret: env("SINK_WHSEC") }];
  if (kind === "order") return [{ kind: "order" }];
  throw new Error(`unknown SINK ${kind}`);
}
