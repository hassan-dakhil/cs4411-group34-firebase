import { collection, doc, getDocsFromServer, limit, orderBy, query } from "firebase/firestore";
import type { DocumentReference, Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../../../src/constants/firestore.ts";
import { readResult } from "./results.ts";
import type { Target } from "./env.ts";
import type { DatasetsFile } from "../seed.ts";

export function loadDatasets(target: Target): DatasetsFile {
  const datasets = readResult<DatasetsFile>(target, "datasets");
  if (!datasets || datasets.datasets.length === 0) throw new Error("No datasets. Run seed.ts first.");
  return datasets;
}

export function groupIdFor(datasets: DatasetsFile, size: number): string {
  const record = datasets.datasets.find((dataset) => dataset.size === size) ?? datasets.datasets[0];
  return record.groupId;
}

export async function firstTasks(db: Firestore, groupId: string, count: number): Promise<DocumentReference[]> {
  const snapshot = await getDocsFromServer(
    query(collection(db, COLLECTIONS.groups, groupId, COLLECTIONS.tasks), orderBy("createdAt"), limit(count)),
  );
  return snapshot.docs.map((document) => document.ref);
}

export function sameDoc(db: Firestore, ref: DocumentReference): DocumentReference {
  return doc(db, ref.path);
}
