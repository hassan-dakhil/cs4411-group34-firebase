import { closeAll, openClient } from "./lib/client.ts";
import { groupExists, seedDataset } from "./lib/dataset.ts";
import type { DatasetRecord } from "./lib/dataset.ts";
import { parseArgs, readNumber, readSizes, readTarget } from "./lib/env.ts";
import { describeEnvironment, readResult, writeResult } from "./lib/results.ts";
import { summarize } from "./lib/stats.ts";

export interface DatasetsFile {
  environment: ReturnType<typeof describeEnvironment>;
  ownerUid: string;
  datasets: DatasetRecord[];
}

const DAILY_FREE_WRITES = 20000;

export async function runSeed(argv?: readonly string[]): Promise<DatasetsFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const sizes = readSizes(args);
  const maxWrites = readNumber(args, "max-writes", target === "live" ? 15000 : Infinity);
  const force = args.get("force") === "true";
  const client = await openClient(target);

  try {
    const previous = readResult<DatasetsFile>(target, "datasets");
    const kept: DatasetRecord[] = [];
    if (previous && previous.ownerUid === client.uid && !force) {
      for (const record of previous.datasets) {
        if (sizes.includes(record.size) && (await groupExists(client.db, record.groupId))) kept.push(record);
      }
    }
    const missing = sizes.filter((size) => !kept.some((record) => record.size === size));
    const plannedWrites = missing.reduce((total, size) => total + size + 1, 0);
    console.log(`[seed] target=${target} reuse=${kept.map((r) => r.size).join(",") || "none"} create=${missing.join(",") || "none"}`);
    console.log(`[seed] planned writes: ${plannedWrites} (Spark free tier: ${DAILY_FREE_WRITES}/day)`);
    if (plannedWrites > maxWrites) {
      throw new Error(`Seeding needs ${plannedWrites} writes, above --max-writes ${maxWrites}. Seed fewer sizes per day.`);
    }

    const created: DatasetRecord[] = [];
    for (const size of missing) {
      const record = await seedDataset(client.db, client.uid, size, (written) => {
        process.stdout.write(`\r[seed] ${size}: ${written}/${size} tasks`);
      });
      process.stdout.write("\n");
      const batches = summarize(record.batchMs);
      console.log(
        `[seed] ${size}: ${record.seedMs.toFixed(0)} ms total, batch of ≤450 median ${batches.median} ms, p95 ${batches.p95} ms`,
      );
      created.push(record);
    }

    const result: DatasetsFile = {
      environment: describeEnvironment(target),
      ownerUid: client.uid,
      datasets: [...kept, ...created].sort((a, b) => a.size - b.size),
    };
    writeResult(target, "datasets", result);
    return result;
  } finally {
    await closeAll([client]);
  }
}

if (import.meta.main) {
  runSeed().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
