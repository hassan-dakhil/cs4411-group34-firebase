import type { FailedWrite, TrackedWrite } from "../../types/sync";

/**
 * Tracks writes that have been started but not yet acknowledged by the server, and the ones
 * the server rejected. Firestore write promises resolve only on acknowledgement, so offline
 * they stay pending until reconnection and may then reject (for example permission-denied if
 * the user was removed from the group meanwhile; Firestore also rolls the local change back).
 *
 * The store lives outside React so a rejection is still reported after the component that
 * started the write has unmounted. It does not survive a page reload: writes queued in
 * IndexedDB are still sent after a reload, but their outcome can no longer be reported.
 */

export interface WriteTrackerState {
  pending: readonly TrackedWrite[];
  failed: readonly FailedWrite[];
}

let state: WriteTrackerState = { pending: [], failed: [] };
let nextId = 1;
const listeners = new Set<() => void>();

function update(next: WriteTrackerState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function subscribeToWriteTracker(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWriteTrackerState(): WriteTrackerState {
  return state;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts tracking `write` without blocking the caller. Every write started this way gets a
 * rejection handler, so a failure is always recorded, even if it happens after reconnecting.
 */
export function trackWrite(label: string, write: Promise<unknown>): void {
  const entry: TrackedWrite = { id: nextId++, label, startedAt: Date.now() };
  update({ ...state, pending: [...state.pending, entry] });
  write.then(
    () => {
      update({ ...state, pending: state.pending.filter((item) => item.id !== entry.id) });
    },
    (error: unknown) => {
      update({
        pending: state.pending.filter((item) => item.id !== entry.id),
        failed: [...state.failed, { ...entry, message: errorMessage(error), failedAt: Date.now() }],
      });
    },
  );
}

export function dismissFailedWrite(id: number): void {
  update({ ...state, failed: state.failed.filter((item) => item.id !== id) });
}
