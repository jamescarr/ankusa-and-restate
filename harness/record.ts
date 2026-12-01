import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageDigests } from "./compose.ts";
import { currentName, ROOT } from "./stacks.ts";

export type Observation = string | number | boolean | null;

/** Merge observations into `results/<STACK>/<drill>.json`. */
export async function record(drill: string, observations: Record<string, Observation>): Promise<void> {
  const stack = currentName();
  const dir = join(ROOT, "results", stack);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${drill}.json`);
  const before = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { observations: Record<string, Observation> }) : null;
  const doc = {
    stack,
    drill,
    ranAt: new Date().toISOString(),
    images: await imageDigests(stack),
    observations: { ...before?.observations, ...observations },
  };
  writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
}
