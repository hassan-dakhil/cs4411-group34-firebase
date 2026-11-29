import { onSnapshot } from "firebase/firestore";
import type { DocumentSnapshot, Query, QuerySnapshot, Unsubscribe } from "firebase/firestore";
import {
  buildGroupTasksQuery,
  buildMyGroupsQuery,
  parseGroup,
  parseGroupQuerySnapshot,
  parseTaskQuerySnapshot,
} from "../db";
import type { DatabaseError } from "../db";
import { toDatabaseError } from "../db/errors";
import { groupDoc } from "../db/paths";
import type { GroupRecord, ParsedList, TaskRecord } from "../../types/firestore";
import type { SyncState } from "../../types/sync";

/**
 * Real-time Firestore subscriptions built on the database layer's query builders and
 * parsers. Every listener sets `includeMetadataChanges: true`, so callbacks also fire when
 * only the sync state changes (for example a pending write being acknowledged), not just
 * when data changes. Each function returns the unsubscribe function, which callers must
 * call on cleanup.
 */

export interface LiveSnapshot<T> {
  data: T;
  invalidIds: string[];
  sync: SyncState;
  pendingIds: ReadonlySet<string>;
}

export type SnapshotHandler<T> = (snapshot: LiveSnapshot<T>) => void;
export type SubscriptionErrorHandler = (error: DatabaseError) => void;

const LISTEN_OPTIONS = { includeMetadataChanges: true } as const;

function pendingDocumentIds(snapshot: QuerySnapshot): Set<string> {
  return new Set(
    snapshot.docs.filter((document) => document.metadata.hasPendingWrites).map((document) => document.id),
  );
}

function subscribeToList<T>(
  query: Query,
  parse: (snapshot: QuerySnapshot) => ParsedList<T>,
  action: string,
  onNext: SnapshotHandler<T[]>,
  onError: SubscriptionErrorHandler,
): Unsubscribe {
  return onSnapshot(
    query,
    LISTEN_OPTIONS,
    (snapshot) => {
      const { items, invalidIds } = parse(snapshot);
      onNext({
        data: items,
        invalidIds,
        sync: {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        },
        pendingIds: pendingDocumentIds(snapshot),
      });
    },
    (error) => onError(toDatabaseError(error, action)),
  );
}

/** All tasks in a group, oldest first. Errors with permission-denied if the user leaves the group. */
export function subscribeToGroupTasks(
  groupId: string,
  onNext: SnapshotHandler<TaskRecord[]>,
  onError: SubscriptionErrorHandler,
): Unsubscribe {
  return subscribeToList(
    buildGroupTasksQuery(groupId),
    parseTaskQuerySnapshot,
    "Syncing tasks",
    onNext,
    onError,
  );
}

/** Groups the signed-in user belongs to, newest first. */
export function subscribeToMyGroups(
  onNext: SnapshotHandler<GroupRecord[]>,
  onError: SubscriptionErrorHandler,
): Unsubscribe {
  return subscribeToList(buildMyGroupsQuery(), parseGroupQuerySnapshot, "Syncing groups", onNext, onError);
}

/**
 * One group document. `data` is null when the document does not exist; a group that fails
 * schema validation is also null, with its ID in `invalidIds`.
 */
export function subscribeToGroup(
  groupId: string,
  onNext: SnapshotHandler<GroupRecord | null>,
  onError: SubscriptionErrorHandler,
): Unsubscribe {
  return onSnapshot(
    groupDoc(groupId),
    LISTEN_OPTIONS,
    (snapshot: DocumentSnapshot) => {
      const group = snapshot.exists() ? parseGroup(snapshot) : null;
      const invalid = snapshot.exists() && group === null;
      onNext({
        data: group,
        invalidIds: invalid ? [snapshot.id] : [],
        sync: {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        },
        pendingIds: snapshot.metadata.hasPendingWrites ? new Set([snapshot.id]) : new Set(),
      });
    },
    (error) => onError(toDatabaseError(error, "Syncing group")),
  );
}
