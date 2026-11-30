import { collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { COLLECTIONS, TASK_STATUSES } from "../../src/constants/firestore.ts";
import { closeAll, openClient } from "./lib/client.ts";
import { generateTasks, taskPayload } from "./lib/dataset.ts";
import { parseArgs, readNumber, readTarget } from "./lib/env.ts";
import { describeEnvironment, writeResult } from "./lib/results.ts";
import { summarize, timed } from "./lib/stats.ts";
import type { Summary } from "./lib/stats.ts";
import { firstTasks, loadDatasets } from "./lib/tasks.ts";

interface WriteResult {
  size: number;
  operation: "update" | "create" | "delete";
  reps: number;
  latency: Summary;
  samples: number[];
}

export interface UpdatesFile {
  environment: ReturnType<typeof describeEnvironment>;
  reps: number;
  totalWrites: number;
  results: WriteResult[];
}

export async function runUpdates(argv?: readonly string[]): Promise<UpdatesFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const reps = readNumber(args, "reps", target === "live" ? 10 : 30);
  const datasets = loadDatasets(target);
  const client = await openClient(target);
  const results: WriteResult[] = [];
  let totalWrites = 0;

  try {
    for (const { size, groupId } of datasets.datasets) {
      const refs = await firstTasks(client.db, groupId, Math.min(reps, size));
      const update: number[] = [];
      for (let rep = 0; rep < reps; rep += 1) {
        const ref = refs[rep % refs.length];
        const status = TASK_STATUSES[rep % TASK_STATUSES.length];
        const { ms } = await timed(() => updateDoc(ref, { status, updatedAt: serverTimestamp() }));
        update.push(ms);
        totalWrites += 1;
      }

      const create: number[] = [];
      const remove: number[] = [];
      const [template] = generateTasks(1, client.uid, 9000 + size);
      const tasksRef = collection(client.db, COLLECTIONS.groups, groupId, COLLECTIONS.tasks);
      for (let rep = 0; rep < reps; rep += 1) {
        const ref = doc(tasksRef);
        create.push((await timed(() => setDoc(ref, taskPayload(template, client.uid)))).ms);
        remove.push((await timed(() => deleteDoc(ref))).ms);
        totalWrites += 2;
      }

      for (const [operation, samples] of [["update", update], ["create", create], ["delete", remove]] as const) {
        const latency = summarize(samples);
        results.push({ size, operation, reps, latency, samples });
        console.log(`[updates] ${String(size).padStart(5)} ${operation.padEnd(6)} median=${latency.median} ms p95=${latency.p95} ms`);
      }
    }
    const result: UpdatesFile = { environment: describeEnvironment(target), reps, totalWrites, results };
    writeResult(target, "updates", result);
    return result;
  } finally {
    await closeAll([client]);
  }
}

if (import.meta.main) {
  runUpdates().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
