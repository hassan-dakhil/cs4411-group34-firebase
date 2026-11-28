import { Timestamp } from "firebase/firestore";
import type { DocumentSnapshot, QuerySnapshot, SnapshotOptions } from "firebase/firestore";
import { UNASSIGNED } from "../../constants/firestore";
import type {
  GroupRecord,
  ParsedList,
  TaskRecord,
  UserProfileRecord,
} from "../../types/firestore";
import { isTaskStatus } from "./validation";

/**
 * Converts raw snapshots into typed records, checking every field instead of trusting the
 * stored data. Real-time listeners (Praveen) should use these same functions on the
 * snapshots they receive so listeners and one-off reads behave identically.
 *
 * A parser returns `null` when a document does not match the schema.
 */

/** Pending `serverTimestamp()` values are read as the local clock instead of `null`. */
export const SNAPSHOT_OPTIONS: SnapshotOptions = { serverTimestamps: "estimate" };

type FieldMap = Record<string, unknown>;

function readRequiredString(data: FieldMap, field: string): string | undefined {
  const value = data[field];
  return typeof value === "string" ? value : undefined;
}

/** A missing or null field becomes `fallback`; any non-string value is invalid. */
function readOptionalString(data: FieldMap, field: string, fallback: string): string | undefined {
  const value = data[field];
  if (value === undefined || value === null) return fallback;
  return typeof value === "string" ? value : undefined;
}

/** A missing or null field becomes `null`; any non-Timestamp value is invalid. */
function readOptionalTimestamp(data: FieldMap, field: string): Timestamp | null | undefined {
  const value = data[field];
  if (value === undefined || value === null) return null;
  return value instanceof Timestamp ? value : undefined;
}

function readStringArray(data: FieldMap, field: string): string[] | undefined {
  const value = data[field];
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter((item): item is string => typeof item === "string");
  return strings.length === value.length ? strings : undefined;
}

function readData(snapshot: DocumentSnapshot): FieldMap | undefined {
  return snapshot.data(SNAPSHOT_OPTIONS);
}

export function parseUserProfile(snapshot: DocumentSnapshot): UserProfileRecord | null {
  const data = readData(snapshot);
  if (!data) return null;
  const displayName = readOptionalString(data, "displayName", "");
  const email = readOptionalString(data, "email", "");
  const photoURL = readOptionalString(data, "photoURL", "");
  const createdAt = readOptionalTimestamp(data, "createdAt");
  const updatedAt = readOptionalTimestamp(data, "updatedAt");
  if (
    displayName === undefined ||
    email === undefined ||
    photoURL === undefined ||
    createdAt === undefined ||
    updatedAt === undefined
  ) {
    return null;
  }
  return { id: snapshot.id, displayName, email, photoURL, createdAt, updatedAt };
}

export function parseGroup(snapshot: DocumentSnapshot): GroupRecord | null {
  const data = readData(snapshot);
  if (!data) return null;
  const name = readRequiredString(data, "name");
  const ownerId = readRequiredString(data, "ownerId");
  const memberIds = readStringArray(data, "memberIds");
  const createdAt = readOptionalTimestamp(data, "createdAt");
  if (
    name === undefined ||
    ownerId === undefined ||
    memberIds === undefined ||
    createdAt === undefined
  ) {
    return null;
  }
  return { id: snapshot.id, name, ownerId, memberIds, createdAt };
}

export function parseTask(snapshot: DocumentSnapshot): TaskRecord | null {
  const data = readData(snapshot);
  const groupId = snapshot.ref.parent.parent?.id;
  if (!data || groupId === undefined) return null;
  const title = readRequiredString(data, "title");
  const status = data.status;
  const createdBy = readRequiredString(data, "createdBy");
  const description = readOptionalString(data, "description", "");
  const assigneeId = readOptionalString(data, "assigneeId", UNASSIGNED);
  const dueDate = readOptionalTimestamp(data, "dueDate");
  const createdAt = readOptionalTimestamp(data, "createdAt");
  const updatedAt = readOptionalTimestamp(data, "updatedAt");
  if (
    title === undefined ||
    !isTaskStatus(status) ||
    createdBy === undefined ||
    description === undefined ||
    assigneeId === undefined ||
    dueDate === undefined ||
    createdAt === undefined ||
    updatedAt === undefined
  ) {
    return null;
  }
  return {
    id: snapshot.id,
    groupId,
    title,
    description,
    status,
    assigneeId,
    dueDate,
    createdBy,
    createdAt,
    updatedAt,
  };
}

function parseQuerySnapshot<T>(
  snapshot: QuerySnapshot,
  parse: (document: DocumentSnapshot) => T | null,
): ParsedList<T> {
  const result: ParsedList<T> = { items: [], invalidIds: [] };
  for (const document of snapshot.docs) {
    const parsed = parse(document);
    if (parsed === null) result.invalidIds.push(document.id);
    else result.items.push(parsed);
  }
  return result;
}

export function parseTaskQuerySnapshot(snapshot: QuerySnapshot): ParsedList<TaskRecord> {
  return parseQuerySnapshot(snapshot, parseTask);
}

export function parseGroupQuerySnapshot(snapshot: QuerySnapshot): ParsedList<GroupRecord> {
  return parseQuerySnapshot(snapshot, parseGroup);
}

export function parseUserQuerySnapshot(snapshot: QuerySnapshot): ParsedList<UserProfileRecord> {
  return parseQuerySnapshot(snapshot, parseUserProfile);
}

export function mergeParsedLists<T>(lists: readonly ParsedList<T>[]): ParsedList<T> {
  return {
    items: lists.flatMap((list) => list.items),
    invalidIds: lists.flatMap((list) => list.invalidIds),
  };
}
