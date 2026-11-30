import { subscribeToMyGroups } from "../services/realtime/subscriptions";
import type { GroupRecord } from "../types/firestore";
import type { LiveResult } from "../types/sync";
import { useLiveSubscription } from "./useLiveSubscription";

const NO_GROUPS: GroupRecord[] = [];

/**
 * Live list of the signed-in user's groups, newest first. A group drops out as soon as the
 * user is removed from it, because it stops matching `memberIds array-contains uid`.
 * Changing `attempt` re-subscribes, for retrying after an error.
 */
export function useMyGroups(attempt = 0): LiveResult<GroupRecord[]> {
  return useLiveSubscription(`my-groups:${attempt}`, NO_GROUPS, subscribeToMyGroups);
}
