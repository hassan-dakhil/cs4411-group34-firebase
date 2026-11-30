import { collection, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { COLLECTIONS } from "../../src/constants/firestore.ts";
import { closeAll, openClients } from "./lib/client.ts";
import { parseArgs, readNumber, readTarget } from "./lib/env.ts";
import { describeEnvironment, writeResult } from "./lib/results.ts";
import { sleep, summarize } from "./lib/stats.ts";
import type { Summary } from "./lib/stats.ts";
import { firstTasks, groupIdFor, loadDatasets, sameDoc } from "./lib/tasks.ts";

export interface PropagationFile {
  environment: ReturnType<typeof describeEnvironment>;
  reps: number;
  datasetSize: number;
  writerAck: Summary;
  documentListener: Summary;
  queryListener: Summary;
  samples: { writerAck: number[]; documentListener: number[]; queryListener: number[] };
}

type Waiter = { marker: string; resolve: (at: number) => void };

export async function runPropagation(argv?: readonly string[]): Promise<PropagationFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const reps = readNumber(args, "reps", target === "live" ? 20 : 50);
  const datasets = loadDatasets(target);
  const datasetSize = Number(args.get("size") ?? 100);
  const groupId = groupIdFor(datasets, datasetSize);
  const [writer, reader] = await openClients(target, 2);

  const docWaiters: Waiter[] = [];
  const queryWaiters: Waiter[] = [];
  const settle = (waiters: Waiter[], description: unknown) => {
    const at = performance.now();
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index].marker === description) {
        waiters[index].resolve(at);
        waiters.splice(index, 1);
      }
    }
  };

  try {
    const [taskRef] = await firstTasks(writer.db, groupId, 1);
    const readerRef = sameDoc(reader.db, taskRef);
    const readerQuery = query(
      collection(reader.db, COLLECTIONS.groups, groupId, COLLECTIONS.tasks),
      orderBy("createdAt"),
      limit(50),
    );

    let docReady!: () => void;
    let queryReady!: () => void;
    const ready = Promise.all([
      new Promise<void>((resolve) => (docReady = resolve)),
      new Promise<void>((resolve) => (queryReady = resolve)),
    ]);
    const stopDoc = onSnapshot(readerRef, (snapshot) => {
      if (!snapshot.metadata.fromCache) docReady();
      settle(docWaiters, snapshot.data()?.description);
    });
    const stopQuery = onSnapshot(readerQuery, (snapshot) => {
      if (!snapshot.metadata.fromCache) queryReady();
      const changed = snapshot.docChanges().find((change) => change.doc.id === taskRef.id);
      if (changed) settle(queryWaiters, changed.doc.data().description);
    });
    await ready;

    const writerAck: number[] = [];
    const documentListener: number[] = [];
    const queryListener: number[] = [];
    for (let rep = 0; rep < reps; rep += 1) {
      const marker = `propagation ${Date.now()} ${rep}`;
      const seenByDoc = new Promise<number>((resolve) => docWaiters.push({ marker, resolve }));
      const seenByQuery = new Promise<number>((resolve) => queryWaiters.push({ marker, resolve }));
      const start = performance.now();
      const ack = updateDoc(taskRef, { description: marker, updatedAt: serverTimestamp() }).then(() => performance.now());
      const [ackAt, docAt, queryAt] = await Promise.all([ack, seenByDoc, seenByQuery]);
      writerAck.push(ackAt - start);
      documentListener.push(docAt - start);
      queryListener.push(queryAt - start);
      await sleep(100);
    }
    stopDoc();
    stopQuery();

    const result: PropagationFile = {
      environment: describeEnvironment(target),
      reps,
      datasetSize,
      writerAck: summarize(writerAck),
      documentListener: summarize(documentListener),
      queryListener: summarize(queryListener),
      samples: { writerAck, documentListener, queryListener },
    };
    console.log(`[propagation] writer ack median=${result.writerAck.median} ms p95=${result.writerAck.p95} ms`);
    console.log(`[propagation] other client (doc listener) median=${result.documentListener.median} ms p95=${result.documentListener.p95} ms`);
    console.log(`[propagation] other client (query listener) median=${result.queryListener.median} ms p95=${result.queryListener.p95} ms`);
    writeResult(target, "propagation", result);
    return result;
  } finally {
    await closeAll([writer, reader]);
  }
}

if (import.meta.main) {
  runPropagation().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
