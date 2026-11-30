import { runConcurrency } from "./concurrency.ts";
import { parseArgs, readTarget } from "./lib/env.ts";
import { runOffline } from "./offline.ts";
import { runPropagation } from "./propagation.ts";
import { runQueries } from "./queries.ts";
import { buildReport } from "./report.ts";
import { runSeed } from "./seed.ts";
import { runUpdates } from "./updates.ts";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const target = readTarget(parseArgs(argv));
  const skip = new Set((parseArgs(argv).get("skip") ?? "").split(",").filter(Boolean));
  const steps: [string, () => Promise<unknown>][] = [
    ["seed", () => runSeed(argv)],
    ["queries", () => runQueries(argv)],
    ["updates", () => runUpdates(argv)],
    ["propagation", () => runPropagation(argv)],
    ["concurrency", () => runConcurrency(argv)],
    ["offline", () => runOffline(argv)],
  ];
  for (const [name, step] of steps) {
    if (skip.has(name)) {
      console.log(`[run-all] skipping ${name}`);
      continue;
    }
    console.log(`\n[run-all] ${name}`);
    await step();
  }
  console.log(`\n[run-all] report: ${buildReport(target)}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
