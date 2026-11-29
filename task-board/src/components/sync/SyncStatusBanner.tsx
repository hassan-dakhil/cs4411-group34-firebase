import type { SyncState } from "../../types/sync";
import "./sync.css";

interface SyncStatusBannerProps {
  sync: SyncState;
  pendingCount: number;
}

/** Firestore sync state for one subscription, from snapshot metadata. */
export function SyncStatusBanner({ sync, pendingCount }: SyncStatusBannerProps) {
  const waiting = `${pendingCount} ${pendingCount === 1 ? "task has" : "tasks have"} changes waiting to sync`;
  let message: string;
  if (sync.fromCache && sync.hasPendingWrites) message = `Showing the offline copy. ${waiting}.`;
  else if (sync.fromCache) message = "Showing cached data that the server has not confirmed yet.";
  else if (sync.hasPendingWrites) message = `${waiting}.`;
  else message = "All changes saved.";

  const tone = sync.fromCache || sync.hasPendingWrites ? "is-waiting" : "is-synced";
  return (
    <p className={`sync-banner ${tone}`} role="status">
      {message}
    </p>
  );
}
