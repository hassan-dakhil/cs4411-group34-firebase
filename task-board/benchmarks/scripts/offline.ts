import {
  disableNetwork,
  enableNetwork,
  getDocFromCache,
  getDocFromServer,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { closeAll, openClient } from "./lib/client.ts";
import { parseArgs, readNumber, readTarget } from "./lib/env.ts";
import { describeEnvironment, writeResult } from "./lib/results.ts";
import { sleep, summarize } from "./lib/stats.ts";
import type { Summary } from "./lib/stats.ts";
import { firstTasks, groupIdFor, loadDatasets } from "./lib/tasks.ts";

interface OfflineResult {
  queuedWrites: number;
  rounds: number;
  localApply: Summary;
  syncAfterReconnect: Summary;
  samples: { localApply: number[]; syncAfterReconnect: number[] };
}

export interface OfflineFile {
  environment: ReturnType<typeof describeEnvironment>;
  note: string;
  totalWrites: number;
  results: OfflineResult[];
}

export async function runOffline(argv?: readonly string[]): Promise<OfflineFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const rounds = readNumber(args, "rounds", target === "live" ? 3 : 5);
  const batchSizes = (args.get("queued") ?? "1,10,100").split(",").map(Number);
  const datasets = loadDatasets(target);
  const groupId = groupIdFor(datasets, 1000);
  const client = await openClient(target);
  let totalWrites = 0;

  try {
    const refs = await firstTasks(client.db, groupId, Math.max(...batchSizes));
    for (const ref of refs) await getDocFromServer(ref);
    const results: OfflineResult[] = [];

    for (const queued of batchSizes) {
      const localApply: number[] = [];
      const syncAfterReconnect: number[] = [];
      for (let round = 0; round < rounds; round += 1) {
        const marker = `offline ${queued} ${round} ${Date.now()}`;
        await disableNetwork(client.db);
        const start = performance.now();
        const pending = refs
          .slice(0, queued)
          .map((ref) => updateDoc(ref, { description: marker, updatedAt: serverTimestamp() }));
        const cached = await getDocFromCache(refs[queued - 1]);
        if (cached.data()?.description !== marker) throw new Error("Offline write was not applied to the local cache.");
        localApply.push(performance.now() - start);
        await sleep(200);
        const reconnect = performance.now();
        await enableNetwork(client.db);
        await Promise.all(pending);
        syncAfterReconnect.push(performance.now() - reconnect);
        totalWrites += queued;
        await sleep(200);
      }
      const result: OfflineResult = {
        queuedWrites: queued,
        rounds,
        localApply: summarize(localApply),
        syncAfterReconnect: summarize(syncAfterReconnect),
        samples: { localApply, syncAfterReconnect },
      };
      results.push(result);
      console.log(
        `[offline] ${String(queued).padStart(3)} queued: local apply median=${result.localApply.median} ms, sync after reconnect median=${result.syncAfterReconnect.median} ms p95=${result.syncAfterReconnect.p95} ms`,
      );
    }

    const output: OfflineFile = {
      environment: describeEnvironment(target),
      note: "Node client with the in-memory cache. Browser persistence (IndexedDB) is covered by the app's sync checks.",
      totalWrites,
      results,
    };
    writeResult(target, "offline", output);
    return output;
  } finally {
    await closeAll([client]);
  }
}

if (import.meta.main) {
  runOffline().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
