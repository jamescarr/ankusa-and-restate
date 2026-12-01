import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = join(ROOT, "stacks", "demo.env");

/** Write `stacks/demo.env` when it is missing. It is never committed: a literal `whsec_` value can trip push protection. */
export function ensureDemoEnv(): void {
  if (existsSync(FILE)) return;
  const whsec = () => "whsec_" + randomBytes(24).toString("base64");
  writeFileSync(
    FILE,
    [`PROVIDER_WHSEC=${whsec()}`, `GITHUB_SECRET=${randomBytes(24).toString("hex")}`, `SINK_WHSEC=${whsec()}`, ""].join("\n"),
  );
}

export function loadDemoEnv(): Record<string, string> {
  ensureDemoEnv();
  const out: Record<string, string> = {};
  for (const line of readFileSync(FILE, "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

if (import.meta.main) ensureDemoEnv();
