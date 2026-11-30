import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const RESULTS_ROOT = resolve(APP_ROOT, "benchmarks/results");
export const FIGURES_ROOT = resolve(APP_ROOT, "benchmarks/figures");

export type Target = "emulator" | "live";

export const EMULATOR = {
  authUrl: "http://127.0.0.1:9099",
  firestoreHost: "127.0.0.1",
  firestorePort: 8080,
} as const;

export function loadEnvFile(): Record<string, string> {
  const path = resolve(APP_ROOT, ".env.local");
  if (!existsSync(path)) throw new Error("task-board/.env.local is missing. Get it from the group.");
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}

export function parseArgs(argv: readonly string[] = process.argv.slice(2)): Map<string, string> {
  const args = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      args.set(token.slice(2), "true");
    } else {
      args.set(token.slice(2), next);
      index += 1;
    }
  }
  return args;
}

export function readTarget(args: Map<string, string>): Target {
  const target = args.get("target") ?? "emulator";
  if (target !== "emulator" && target !== "live") {
    throw new Error(`--target must be "emulator" or "live", not "${target}".`);
  }
  if (target === "live" && args.get("yes-live") !== "true") {
    throw new Error("Refusing to run against the live project without --yes-live.");
  }
  return target;
}

export function readNumber(args: Map<string, string>, name: string, fallback: number): number {
  const raw = args.get(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${name} must be a non-negative number.`);
  return value;
}

export function readSizes(args: Map<string, string>): number[] {
  const raw = args.get("sizes") ?? "100,1000,10000";
  return raw.split(",").map((part) => {
    const size = Number(part);
    if (!Number.isInteger(size) || size <= 0) throw new Error(`Invalid dataset size "${part}".`);
    return size;
  });
}

export async function assertEmulatorRunning(): Promise<void> {
  try {
    await fetch(`http://${EMULATOR.firestoreHost}:${EMULATOR.firestorePort}/`, {
      signal: AbortSignal.timeout(2000),
    });
    await fetch(`${EMULATOR.authUrl}/`, { signal: AbortSignal.timeout(2000) });
  } catch {
    throw new Error("The Auth and Firestore emulators are not running. Start them with npm run emulators.");
  }
}
