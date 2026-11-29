import { useSyncExternalStore } from "react";
import { getWriteTrackerState, subscribeToWriteTracker } from "../services/realtime/writeTracker";
import type { WriteTrackerState } from "../services/realtime/writeTracker";

/** Writes waiting for server acknowledgement, and writes the server rejected. */
export function useWriteTracker(): WriteTrackerState {
  return useSyncExternalStore(subscribeToWriteTracker, getWriteTrackerState);
}
