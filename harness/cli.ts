import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { compose } from "./compose.ts";
import { send } from "./provider.ts";
import { waitReady } from "./ready.ts";
import { ensureDemoEnv } from "./secrets.ts";
import { isStackName, ROOT, STACK_NAMES, type StackName } from "./stacks.ts";

const rand = () => randomBytes(3).toString("hex");

function stackArg(value: string | undefined): StackName {
  if (!isStackName(value)) throw new Error(`stack must be one of ${STACK_NAMES.join(", ")}; got ${value}`);
  return value;
}

async function up(stack: StackName): Promise<void> {
  ensureDemoEnv();
  await compose(stack, "up", "-d", "--build");
  await waitReady(stack);
  console.log(`${stack} is up`);
}

async function down(stack: StackName): Promise<void> {
  await compose(stack, "down", "-v", "--remove-orphans");
}

function runNode(args: string[], env: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("node", args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function drillStack(stack: StackName): Promise<boolean> {
  rmSync(join(ROOT, "results", stack), { recursive: true, force: true });
  try {
    await up(stack);
    const code = await runNode(["--test", "--test-concurrency=1", "harness/drills/*.test.ts"], { STACK: stack });
    return code === 0;
  } catch (e) {
    console.error(`stack ${stack} failed to start:`, e);
    return false;
  } finally {
    await down(stack).catch((e) => console.error(`down ${stack} failed:`, e));
  }
}

const [command, ...rest] = process.argv.slice(2);

if (command === "up") {
  await up(stackArg(rest[0]));
} else if (command === "down") {
  await down(stackArg(rest[0]));
} else if (command === "send") {
  const { values } = parseArgs({
    args: rest,
    options: {
      stack: { type: "string" },
      source: { type: "string", default: "orders" },
      event: { type: "string", default: `evt_${rand()}` },
      order: { type: "string", default: `ord_${rand()}` },
      forge: { type: "boolean", default: false },
      mode: { type: "string", default: "call" },
    },
  });
  const r = await send(stackArg(values.stack), {
    source: values.source as "orders" | "github",
    eventId: values.event!,
    orderId: values.order!,
    forge: values.forge,
    mode: values.mode as "call" | "send",
  });
  console.log(r.status ?? r.error, r.body);
} else if (command === "drill") {
  const target = rest[0] ?? "all";
  const stacks = target === "all" ? STACK_NAMES : [stackArg(target)];
  let failed = false;
  for (const stack of stacks) {
    console.log(`\n=== drills: ${stack} ===`);
    if (!(await drillStack(stack))) failed = true;
  }
  await runNode(["harness/report.ts"], {});
  process.exit(failed ? 1 : 0);
} else {
  console.error("usage: cli.ts up|down <stack> | send --stack <s> [--source orders] [--event e] [--order o] [--forge] [--mode call|send] | drill [<stack>|all]");
  process.exit(2);
}
