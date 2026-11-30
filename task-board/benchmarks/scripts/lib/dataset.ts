import { Timestamp, collection, doc, getDoc, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { COLLECTIONS, UNASSIGNED } from "../../../src/constants/firestore.ts";
import type { TaskStatus } from "../../../src/types/firestore.ts";

export const DATASET_SEED = 4411;
export const BASE_TIME = Date.UTC(2026, 11, 1, 12, 0, 0);
export const BENCH_MEMBERS = ["bench-member-a", "bench-member-b", "bench-member-c"] as const;
export const BATCH_SIZE = 450;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SyntheticTask {
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: string;
  dueDate: Date | null;
}

export interface DatasetRecord {
  size: number;
  groupId: string;
  seed: number;
  ownerUid: string;
  writes: number;
  seedMs: number;
  batchMs: number[];
}

export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, weighted: readonly (readonly [T, number])[]): T {
  const roll = random();
  let total = 0;
  for (const [value, weight] of weighted) {
    total += weight;
    if (roll < total) return value;
  }
  return weighted[weighted.length - 1][0];
}

const WORDS = [
  "report", "schema", "index", "query", "listener", "rules", "slides", "demo",
  "benchmark", "review", "draft", "meeting", "deploy", "fix", "test", "figure",
];

export function generateTasks(count: number, ownerUid: string, seed = DATASET_SEED): SyntheticTask[] {
  const random = createRandom(seed + count);
  const statuses = [["todo", 0.4], ["in_progress", 0.3], ["done", 0.3]] as const;
  const assignees = [
    [ownerUid, 0.25],
    [BENCH_MEMBERS[0], 0.2],
    [BENCH_MEMBERS[1], 0.2],
    [BENCH_MEMBERS[2], 0.2],
    [UNASSIGNED, 0.15],
  ] as const;
  const tasks: SyntheticTask[] = [];
  for (let index = 0; index < count; index += 1) {
    const words = Array.from({ length: 12 }, () => WORDS[Math.floor(random() * WORDS.length)]);
    const hasDueDate = random() >= 0.2;
    const dayOffset = Math.floor(random() * 90) - 30;
    tasks.push({
      title: `Task ${index + 1}: ${words.slice(0, 3).join(" ")}`,
      description: words.join(" "),
      status: pick(random, statuses),
      assigneeId: pick(random, assignees),
      dueDate: hasDueDate ? new Date(BASE_TIME + dayOffset * DAY_MS) : null,
    });
  }
  return tasks;
}

export function taskPayload(task: SyntheticTask, createdBy: string) {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    assigneeId: task.assigneeId,
    dueDate: task.dueDate === null ? null : Timestamp.fromDate(task.dueDate),
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function groupExists(db: Firestore, groupId: string): Promise<boolean> {
  try {
    return (await getDoc(doc(db, COLLECTIONS.groups, groupId))).exists();
  } catch {
    return false;
  }
}

export async function seedDataset(
  db: Firestore,
  ownerUid: string,
  size: number,
  onBatch: (written: number) => void,
): Promise<DatasetRecord> {
  const groupRef = doc(collection(db, COLLECTIONS.groups));
  const start = performance.now();
  await setDoc(groupRef, {
    name: `Benchmark dataset (${size} tasks)`,
    ownerId: ownerUid,
    memberIds: [ownerUid, ...BENCH_MEMBERS],
    createdAt: serverTimestamp(),
  });
  const tasks = generateTasks(size, ownerUid);
  const tasksRef = collection(db, COLLECTIONS.groups, groupRef.id, COLLECTIONS.tasks);
  const batchMs: number[] = [];
  for (let offset = 0; offset < tasks.length; offset += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const task of tasks.slice(offset, offset + BATCH_SIZE)) {
      batch.set(doc(tasksRef), taskPayload(task, ownerUid));
    }
    const batchStart = performance.now();
    await batch.commit();
    batchMs.push(performance.now() - batchStart);
    onBatch(Math.min(offset + BATCH_SIZE, tasks.length));
  }
  return {
    size,
    groupId: groupRef.id,
    seed: DATASET_SEED,
    ownerUid,
    writes: size + 1,
    seedMs: performance.now() - start,
    batchMs,
  };
}
