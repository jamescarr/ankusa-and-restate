import { PORTS } from "./stacks.ts";

const base = `http://127.0.0.1:${PORTS.ankusaAdmin}`;

export type DlqEntry = { sink?: string; error_class?: string; reason?: string; [k: string]: unknown };

export async function dlq(): Promise<{ total: number; entries: DlqEntry[] }> {
  const res = await fetch(`${base}/v1/dlq`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`GET /v1/dlq answered ${res.status}`);
  return (await res.json()) as { total: number; entries: DlqEntry[] };
}

export async function replayDlq(sourceId: string): Promise<string> {
  const res = await fetch(`${base}/v1/replays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "dlq", source_id: sourceId, rate: 100 }),
    signal: AbortSignal.timeout(5000),
  });
  if (res.status !== 202) throw new Error(`POST /v1/replays answered ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { id: string }).id;
}

export async function replay(id: string): Promise<{ id: string; state: string; [k: string]: unknown }> {
  const res = await fetch(`${base}/v1/replays/${id}`, { signal: AbortSignal.timeout(5000) });
  return (await res.json()) as { id: string; state: string };
}

export async function quarantineCount(): Promise<number> {
  const res = await fetch(`${base}/v1/quarantine`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`GET /v1/quarantine answered ${res.status}`);
  return ((await res.json()) as { entries: unknown[] }).entries.length;
}

/** Prometheus lines whose name starts with `prefix`. */
export async function metricLines(prefix: string): Promise<string[]> {
  const res = await fetch(`${base}/metrics`, { signal: AbortSignal.timeout(5000) });
  const text = await res.text();
  return text.split("\n").filter((l) => l.startsWith(prefix));
}
