import { useCallback } from "react";
import { subscribeToGroupTasks } from "../services/realtime/subscriptions";
import type { SnapshotHandler, SubscriptionErrorHandler } from "../services/realtime/subscriptions";
import type { TaskRecord } from "../types/firestore";
import type { LiveResult } from "../types/sync";
import { useLiveSubscription } from "./useLiveSubscription";

const NO_TASKS: TaskRecord[] = [];

/**
 * Live tasks of one group, oldest first, with sync state. `pendingIds` lists tasks with
 * local changes the server has not acknowledged yet. If the user is removed from the group
 * the result switches to status "error" with code permission-denied.
 */
export function useGroupTasks(groupId: string): LiveResult<TaskRecord[]> {
  const subscribe = useCallback(
    (onNext: SnapshotHandler<TaskRecord[]>, onError: SubscriptionErrorHandler) =>
      subscribeToGroupTasks(groupId, onNext, onError),
    [groupId],
  );
  return useLiveSubscription(`tasks:${groupId}`, NO_TASKS, subscribe);
}
