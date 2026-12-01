export type OrderEvent = { id: string; type: string; order_id: string; amount: number };

/** The order event inside a hook body, or `null` when the body is not one. */
export function parseOrderEvent(body: Uint8Array): OrderEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(body).toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.type !== "string" || typeof v.order_id !== "string") return null;
  if (typeof v.amount !== "number") return null;
  return { id: v.id, type: v.type, order_id: v.order_id, amount: v.amount };
}
