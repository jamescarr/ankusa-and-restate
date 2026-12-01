import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ROOT, type StackName } from "./stacks.ts";

const run = promisify(execFile);

export async function compose(stack: StackName, ...args: string[]): Promise<string> {
  const { stdout, stderr } = await run("docker", ["compose", "-f", `stacks/${stack}/docker-compose.yml`, ...args], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout + stderr;
}

const cache = new Map<StackName, Record<string, string>>();

/** Image reference -> repo digest (or the local image id for the image this repo builds). */
export async function imageDigests(stack: StackName): Promise<Record<string, string>> {
  const hit = cache.get(stack);
  if (hit) return hit;
  const images = (await compose(stack, "config", "--images")).split("\n").map((l) => l.trim()).filter(Boolean);
  const out: Record<string, string> = {};
  for (const image of [...new Set(images)]) {
    try {
      const { stdout } = await run("docker", [
        "image",
        "inspect",
        "--format",
        "{{if .RepoDigests}}{{index .RepoDigests 0}}{{else}}{{.Id}}{{end}}",
        image,
      ]);
      out[image] = stdout.trim();
    } catch {
      out[image] = "unknown";
    }
  }
  cache.set(stack, out);
  return out;
}
