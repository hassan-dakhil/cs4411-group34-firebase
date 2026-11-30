import { FirebaseError } from "firebase/app";
import {
  Timestamp,
  collection,
  collectionGroup,
  getCountFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import type { Firestore, Query } from "firebase/firestore";
import { COLLECTIONS } from "../../src/constants/firestore.ts";
import { closeAll, openClient } from "./lib/client.ts";
import { BASE_TIME, BENCH_MEMBERS } from "./lib/dataset.ts";
import { parseArgs, readNumber, readTarget } from "./lib/env.ts";
import { describeEnvironment, readResult, writeResult } from "./lib/results.ts";
import { summarize, timed } from "./lib/stats.ts";
import type { Summary } from "./lib/stats.ts";
import type { DatasetsFile } from "./seed.ts";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Pattern {
  id: string;
  label: string;
  index: string;
  kind: "docs" | "count";
  fullScan?: boolean;
  maxDocs: number | null;
  build(db: Firestore, groupId: string): Query;
}

function tasks(db: Firestore, groupId: string) {
  return collection(db, COLLECTIONS.groups, groupId, COLLECTIONS.tasks);
}

const base = Timestamp.fromMillis(BASE_TIME);

export const PATTERNS: readonly Pattern[] = [
  {
    id: "page-10", label: "First 10 by createdAt", index: "automatic single-field (createdAt)",
    kind: "docs", maxDocs: 10,
    build: (db, g) => query(tasks(db, g), orderBy("createdAt"), limit(10)),
  },
  {
    id: "page-50", label: "First 50 by createdAt", index: "automatic single-field (createdAt)",
    kind: "docs", maxDocs: 50,
    build: (db, g) => query(tasks(db, g), orderBy("createdAt"), limit(50)),
  },
  {
    id: "page-500", label: "First 500 by createdAt", index: "automatic single-field (createdAt)",
    kind: "docs", maxDocs: 500,
    build: (db, g) => query(tasks(db, g), orderBy("createdAt"), limit(500)),
  },
  {
    id: "all", label: "All tasks by createdAt (the board's query)", index: "automatic single-field (createdAt)",
    kind: "docs", fullScan: true, maxDocs: null,
    build: (db, g) => query(tasks(db, g), orderBy("createdAt")),
  },
  {
    id: "status-eq", label: "status == done, limit 50 (no sort)", index: "automatic single-field (status)",
    kind: "docs", maxDocs: 50,
    build: (db, g) => query(tasks(db, g), where("status", "==", "done"), limit(50)),
  },
  {
    id: "status-due", label: "status == todo, by dueDate, limit 50", index: "composite (status, dueDate)",
    kind: "docs", maxDocs: 50,
    build: (db, g) => query(tasks(db, g), where("status", "==", "todo"), orderBy("dueDate"), limit(50)),
  },
  {
    id: "assignee-due", label: "assigneeId == member, by dueDate, limit 50", index: "composite (assigneeId, dueDate)",
    kind: "docs", maxDocs: 50,
    build: (db, g) =>
      query(tasks(db, g), where("assigneeId", "==", BENCH_MEMBERS[0]), orderBy("dueDate"), limit(50)),
  },
  {
    id: "assignee-status-due", label: "assigneeId == member and status == in_progress, by dueDate, limit 50",
    index: "composite (assigneeId, status, dueDate)", kind: "docs", maxDocs: 50,
    build: (db, g) =>
      query(
        tasks(db, g),
        where("assigneeId", "==", BENCH_MEMBERS[0]),
        where("status", "==", "in_progress"),
        orderBy("dueDate"),
        limit(50),
      ),
  },
  {
    id: "overdue", label: "Overdue: status in [todo, in_progress] and dueDate < now, limit 50",
    index: "composite (status, dueDate)", kind: "docs", maxDocs: 50,
    build: (db, g) =>
      query(
        tasks(db, g),
        where("status", "in", ["todo", "in_progress"]),
        where("dueDate", "<", base),
        orderBy("dueDate"),
        limit(50),
      ),
  },
  {
    id: "due-week", label: "Due in the next 7 days, limit 50", index: "automatic single-field (dueDate)",
    kind: "docs", maxDocs: 50,
    build: (db, g) =>
      query(
        tasks(db, g),
        where("dueDate", ">=", base),
        where("dueDate", "<", Timestamp.fromMillis(BASE_TIME + WEEK_MS)),
        orderBy("dueDate"),
        limit(50),
      ),
  },
  {
    id: "count", label: "count() of all tasks (aggregation)", index: "automatic single-field",
    kind: "count", maxDocs: null,
    build: (db, g) => query(tasks(db, g)),
  },
];

export interface PatternResult {
  size: number;
  pattern: string;
  label: string;
  index: string;
  reps: number;
  docsReturned: number;
  readsPerRun: number;
  latency: Summary;
  samples: number[];
}

interface ProbeResult {
  query: string;
  outcome: "succeeded" | "failed-precondition" | "other-error";
  detail: string;
}

export interface QueriesFile {
  environment: ReturnType<typeof describeEnvironment>;
  reps: number;
  fullScanReps: number;
  estimatedReadBudget: number;
  totalReads: number;
  results: PatternResult[];
  crossGroup: PatternResult | null;
  missingIndexProbe: ProbeResult;
}

function readsFor(pattern: Pattern, size: number, docs: number): number {
  if (pattern.kind === "count") return Math.max(1, Math.ceil(size / 1000));
  return Math.max(1, docs);
}

function expectedDocs(pattern: Pattern, size: number): number {
  return pattern.maxDocs === null ? size : Math.min(pattern.maxDocs, size);
}

async function runOnce(db: Firestore, pattern: Pattern, groupId: string): Promise<{ ms: number; docs: number }> {
  const built = pattern.build(db, groupId);
  if (pattern.kind === "count") {
    const { ms, value } = await timed(() => getCountFromServer(built));
    return { ms, docs: value.data().count };
  }
  const { ms, value } = await timed(() => getDocsFromServer(built));
  return { ms, docs: value.size };
}

export async function runQueries(argv?: readonly string[]): Promise<QueriesFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const live = target === "live";
  const reps = readNumber(args, "reps", live ? 5 : 30);
  const fullScanReps = readNumber(args, "full-reps", live ? 2 : 10);
  const maxReads = readNumber(args, "max-reads", live ? 40000 : Infinity);
  const datasets = readResult<DatasetsFile>(target, "datasets");
  if (!datasets || datasets.datasets.length === 0) throw new Error("No datasets. Run seed.ts first.");

  let budget = 0;
  for (const { size } of datasets.datasets) {
    for (const pattern of PATTERNS) {
      const runs = pattern.fullScan ? fullScanReps + (live ? 0 : 1) : reps + 1;
      budget += runs * (pattern.kind === "count" ? Math.max(1, Math.ceil(size / 1000)) : expectedDocs(pattern, size));
    }
  }
  budget += (reps + 1) * 50 + 1;
  console.log(`[queries] target=${target} reps=${reps} full-scan reps=${fullScanReps} estimated reads ≤ ${budget}`);
  if (budget > maxReads) {
    throw new Error(`Estimated ${budget} reads exceeds --max-reads ${maxReads} (Spark: 50000 reads/day). Lower --reps or --full-reps.`);
  }

  const client = await openClient(target);
  let totalReads = 0;
  const results: PatternResult[] = [];
  try {
    for (const { size, groupId } of datasets.datasets) {
      for (const pattern of PATTERNS) {
        const runs = pattern.fullScan ? fullScanReps : reps;
        const warmup = !(pattern.fullScan && live);
        if (warmup) {
          const first = await runOnce(client.db, pattern, groupId);
          totalReads += readsFor(pattern, size, first.docs);
        }
        const samples: number[] = [];
        let docs = 0;
        for (let rep = 0; rep < runs; rep += 1) {
          const run = await runOnce(client.db, pattern, groupId);
          samples.push(run.ms);
          docs = run.docs;
          totalReads += readsFor(pattern, size, run.docs);
        }
        const latency = summarize(samples);
        results.push({
          size, pattern: pattern.id, label: pattern.label, index: pattern.index,
          reps: runs, docsReturned: docs, readsPerRun: readsFor(pattern, size, docs), latency, samples,
        });
        console.log(
          `[queries] ${String(size).padStart(5)} ${pattern.id.padEnd(20)} docs=${String(docs).padStart(5)} median=${latency.median} ms p95=${latency.p95} ms`,
        );
      }
    }

    const crossGroupQuery = query(
      collectionGroup(client.db, COLLECTIONS.tasks),
      where("assigneeId", "==", client.uid),
      orderBy("dueDate"),
      limit(50),
    );
    await getDocsFromServer(crossGroupQuery);
    totalReads += 50;
    const crossSamples: number[] = [];
    let crossDocs = 0;
    for (let rep = 0; rep < reps; rep += 1) {
      const { ms, value } = await timed(() => getDocsFromServer(crossGroupQuery));
      crossSamples.push(ms);
      crossDocs = value.size;
      totalReads += Math.max(1, value.size);
    }
    const crossGroup: PatternResult = {
      size: datasets.datasets.reduce((total, record) => total + record.size, 0),
      pattern: "my-tasks",
      label: "My tasks across all groups (collection group), by dueDate, limit 50",
      index: "composite collection group (assigneeId, dueDate)",
      reps, docsReturned: crossDocs, readsPerRun: Math.max(1, crossDocs),
      latency: summarize(crossSamples), samples: crossSamples,
    };
    console.log(`[queries] my-tasks (collection group) median=${crossGroup.latency.median} ms p95=${crossGroup.latency.p95} ms`);

    const probeGroup = datasets.datasets[0].groupId;
    let missingIndexProbe: ProbeResult;
    try {
      await getDocsFromServer(
        query(tasks(client.db, probeGroup), where("status", "==", "todo"), orderBy("title"), limit(10)),
      );
      totalReads += 10;
      missingIndexProbe = {
        query: "status == todo, orderBy title (no composite index defined)",
        outcome: "succeeded",
        detail: live ? "unexpected: the query ran without a composite index" : "the emulator does not enforce index requirements",
      };
    } catch (error) {
      const code = error instanceof FirebaseError ? error.code : "unknown";
      missingIndexProbe = {
        query: "status == todo, orderBy title (no composite index defined)",
        outcome: code === "failed-precondition" ? "failed-precondition" : "other-error",
        detail: error instanceof Error ? error.message.split("\n")[0] : String(error),
      };
    }
    console.log(`[queries] missing-index probe: ${missingIndexProbe.outcome}`);

    const result: QueriesFile = {
      environment: describeEnvironment(target),
      reps, fullScanReps, estimatedReadBudget: budget, totalReads,
      results, crossGroup, missingIndexProbe,
    };
    writeResult(target, "queries", result);
    console.log(`[queries] billed-equivalent document reads: ${totalReads}`);
    return result;
  } finally {
    await closeAll([client]);
  }
}

if (import.meta.main) {
  runQueries().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
