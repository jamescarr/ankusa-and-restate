import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export type StackName = "ankusa-only" | "restate-port" | "restate-only" | "together";

export type Stack = {
  /** Who faces the provider. */
  edge: "ankusa" | "restate";
  /** Who runs the handler. */
  processing: "worker" | "restate";
  /** The compose service drill 08 kills. */
  edgeService: "ankusa" | "restate";
  /** The compose service drill 07 stops. */
  processingService: "worker" | "restate-app";
  /** What `waitReady` expects in `sys_service`. */
  restateServices: string[];
};

export const STACK_NAMES: StackName[] = ["ankusa-only", "restate-port", "restate-only", "together"];

export const STACKS: Record<StackName, Stack> = {
  "ankusa-only": { edge: "ankusa", processing: "worker", edgeService: "ankusa", processingService: "worker", restateServices: [] },
  "restate-port": {
    edge: "restate",
    processing: "worker",
    edgeService: "restate",
    processingService: "worker",
    restateServices: ["Webhooks", "Delivery"],
  },
  "restate-only": {
    edge: "restate",
    processing: "restate",
    edgeService: "restate",
    processingService: "restate-app",
    restateServices: ["Webhooks", "Order"],
  },
  together: {
    edge: "ankusa",
    processing: "restate",
    edgeService: "ankusa",
    processingService: "restate-app",
    restateServices: ["AnkusaInbox", "Order"],
  },
};

export const PORTS = {
  ankusaIngest: 14000,
  ankusaAdmin: 14002,
  restateIngress: 18080,
  restateAdmin: 19070,
  ledger: 13000,
} as const;

export function isStackName(name: string | undefined): name is StackName {
  return name !== undefined && (STACK_NAMES as string[]).includes(name);
}

export function currentName(): StackName {
  const name = process.env.STACK;
  if (!isStackName(name)) throw new Error(`STACK must be one of ${STACK_NAMES.join(", ")}; got ${name}`);
  return name;
}

export function current(): Stack {
  return STACKS[currentName()];
}
