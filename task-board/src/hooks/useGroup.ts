import { useCallback } from "react";
import { subscribeToGroup } from "../services/realtime/subscriptions";
import type { SnapshotHandler, SubscriptionErrorHandler } from "../services/realtime/subscriptions";
import type { GroupRecord } from "../types/firestore";
import type { LiveResult } from "../types/sync";
import { useLiveSubscription } from "./useLiveSubscription";

/**
 * Live group document, for example to see membership changes immediately. `data` is null if
 * the group does not exist or fails schema validation. A user who is not (or is no longer) a
 * member gets status "error" with code permission-denied.
 */
export function useGroup(groupId: string): LiveResult<GroupRecord | null> {
  const subscribe = useCallback(
    (onNext: SnapshotHandler<GroupRecord | null>, onError: SubscriptionErrorHandler) =>
      subscribeToGroup(groupId, onNext, onError),
    [groupId],
  );
  return useLiveSubscription(`group:${groupId}`, null, subscribe);
}
