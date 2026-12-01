import { createServer } from "node:http";

type Effect = {
  key: string;
  kind: string;
  orderId: string;
  via: string;
  attempts: number;
  firstAt: number;
  lastAt: number;
};

const effects = new Map<string, Effect>();
const chaos = new Map<string, number>();

async function readJson(req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://ledger");
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "POST" && url.pathname === "/effects") {
      const b = await readJson(req);
      const key = String(b.key);
      const now = Date.now();
      const seen = effects.get(key);
      if (seen) {
        seen.attempts += 1;
        seen.lastAt = now;
        return json(200, { applied: false, attempts: seen.attempts });
      }
      effects.set(key, {
        key,
        kind: String(b.kind),
        orderId: String(b.orderId),
        via: String(b.via),
        attempts: 1,
        firstAt: now,
        lastAt: now,
      });
      return json(200, { applied: true, attempts: 1 });
    }
    if (req.method === "GET" && url.pathname === "/effects") {
      const orderId = url.searchParams.get("orderId");
      const all = [...effects.values()].filter((e) => orderId === null || e.orderId === orderId);
      return json(200, { effects: all });
    }
    if (req.method === "POST" && url.pathname === "/chaos/arm") {
      const b = await readJson(req);
      chaos.set(String(b.point), Number(b.count));
      res.writeHead(204).end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/chaos/take") {
      const b = await readJson(req);
      const point = String(b.point);
      const left = chaos.get(point) ?? 0;
      if (left > 0) {
        chaos.set(point, left - 1);
        return json(200, { fire: true });
      }
      return json(200, { fire: false });
    }
    if (req.method === "POST" && url.pathname === "/reset") {
      effects.clear();
      chaos.clear();
      res.writeHead(204).end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200).end();
      return;
    }
    res.writeHead(404).end();
  } catch (e) {
    json(500, { error: String(e) });
  }
}).listen(3000, () => console.log("ledger listening on 3000"));
