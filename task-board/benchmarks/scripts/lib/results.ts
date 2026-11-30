import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { resolve } from "node:path";
import { APP_ROOT, RESULTS_ROOT, loadEnvFile } from "./env.ts";
import type { Target } from "./env.ts";

export interface Environment {
  target: Target;
  label: string;
  projectId: string;
  firestoreLocation: string;
  firebaseSdk: string;
  node: string;
  os: string;
  cpu: string;
  memoryGb: number;
  startedAt: string;
}

export function describeEnvironment(target: Target): Environment {
  const sdk = JSON.parse(
    readFileSync(resolve(APP_ROOT, "node_modules/firebase/package.json"), "utf8"),
  ) as { version: string };
  return {
    target,
    label:
      target === "emulator"
        ? "Local Firebase Emulator Suite (NOT representative of production performance)"
        : "Hosted Cloud Firestore (live project)",
    projectId: loadEnvFile().VITE_FIREBASE_PROJECT_ID ?? "unknown",
    firestoreLocation: target === "emulator" ? "localhost" : "northamerica-northeast2",
    firebaseSdk: sdk.version,
    node: process.versions.node,
    os: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model.trim() ?? "unknown",
    memoryGb: Math.round(totalmem() / 1024 ** 3),
    startedAt: new Date().toISOString(),
  };
}

function targetDir(target: Target): string {
  const dir = resolve(RESULTS_ROOT, target);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeResult(target: Target, name: string, data: unknown): string {
  const path = resolve(targetDir(target), `${name}.json`);
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  return path;
}

export function readResult<T>(target: Target, name: string): T | null {
  const path = resolve(RESULTS_ROOT, target, `${name}.json`);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
