import type { DatabaseError } from "../services/db";

/**
 * Synchronization state reported by Firestore snapshot metadata. The two flags are
 * independent: data can come from the cache with no local changes, or from the server
 * while local changes are still waiting to be acknowledged.
 */
export interface SyncState {
  /** The data has not yet been confirmed by the server (offline or still connecting). */
  fromCache: boolean;
  /** At least one document in the result has local changes the server has not acknowledged. */
  hasPendingWrites: boolean;
}

export type LiveStatus = "loading" | "ready" | "error";

/** What every real-time hook returns. */
export interface LiveResult<T> {
  data: T;
  status: LiveStatus;
  error: DatabaseError | null;
  sync: SyncState;
  /** IDs of documents skipped because they do not match the shared schema. */
  invalidIds: string[];
  /** IDs of documents with local changes waiting to sync. */
  pendingIds: ReadonlySet<string>;
}

export interface ConnectionStatus {
  /** The browser reports a network connection. This says nothing about reaching Firebase. */
  browserOnline: boolean;
  /**
   * Connection to the Realtime Database, from `.info/connected`. `null` until the first value.
   * Firestore has no public equivalent; use SyncState.fromCache for Firestore data.
   */
  realtimeDbConnected: boolean | null;
  /** Development only: the network toggle has disconnected Firestore and the Realtime Database. */
  simulatedOffline: boolean;
}

/** "unknown" is only used by the UI before a user's presence has loaded. */
export type PresenceState = "online" | "offline" | "unknown";

/**
 * Derived from `/status/{uid}/connections` in the Realtime Database: one child per open tab
 * or device. The user is online while at least one connection exists.
 */
export interface PresenceRecord {
  uid: string;
  state: "online" | "offline";
  connectionCount: number;
}

/** A write the server has not yet acknowledged, or one it rejected. */
export interface TrackedWrite {
  id: number;
  /** Human-readable description, e.g. `Saving "Write report"`. */
  label: string;
  startedAt: number;
}

export interface FailedWrite extends TrackedWrite {
  message: string;
  failedAt: number;
}
