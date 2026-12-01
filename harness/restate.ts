import { PORTS } from "./stacks.ts";

const admin = `http://127.0.0.1:${PORTS.restateAdmin}`;

export async function sql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  const res = await fetch(`${admin}/query`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`POST /query answered ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { rows: T[] }).rows;
}

export async function serviceNames(): Promise<string[]> {
  return (await sql<{ name: string }>("select name from sys_service")).map((r) => r.name);
}

export type PausedInvocation = {
  id: string;
  target_service_name: string;
  target_handler_name: string;
  last_failure: string | null;
};

export async function paused(): Promise<PausedInvocation[]> {
  return await sql<PausedInvocation>(
    "select id, target_service_name, target_handler_name, last_failure from sys_invocation where status = 'paused'",
  );
}

export async function resume(id: string): Promise<void> {
  const res = await fetch(`${admin}/invocations/${id}/resume`, { method: "PATCH", signal: AbortSignal.timeout(10_000) });
  if (!res.ok && res.status !== 202) throw new Error(`resume ${id} answered ${res.status}: ${await res.text()}`);
}

export async function failedCount(service: string, handler: string): Promise<number> {
  const rows = await sql<{ n: number | string }>(
    `select count(*) as n from sys_invocation where target_service_name = '${service}' and target_handler_name = '${handler}' and status = 'completed' and completion_result = 'failure'`,
  );
  return Number(rows[0]?.n ?? 0);
}
