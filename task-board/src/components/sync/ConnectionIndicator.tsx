import { useConnectionStatus } from "../../hooks/useConnectionStatus";
import { useWriteTracker } from "../../hooks/useWriteTracker";
import "./sync.css";

/**
 * Header connection indicator. Online/offline comes from the browser and the Realtime
 * Database connection; the pending count is writes Firestore has not yet acknowledged.
 */
export function ConnectionIndicator() {
  const { browserOnline, realtimeDbConnected, simulatedOffline } = useConnectionStatus();
  const { pending } = useWriteTracker();

  let label: string;
  let tone: "is-online" | "is-offline" | "is-warning";
  if (simulatedOffline) {
    label = "Offline (simulated)";
    tone = "is-offline";
  } else if (!browserOnline) {
    label = "Offline";
    tone = "is-offline";
  } else if (realtimeDbConnected === null) {
    label = "Connecting…";
    tone = "is-warning";
  } else if (!realtimeDbConnected) {
    label = "Reconnecting…";
    tone = "is-warning";
  } else {
    label = "Online";
    tone = "is-online";
  }

  return (
    <span
      className="sync-indicator"
      role="status"
      title="Browser network state and Realtime Database connection. Firestore sync state is shown on each board."
    >
      <span className={`presence-dot ${tone}`} aria-hidden="true" />
      {label}
      {pending.length > 0 && ` · ${pending.length} waiting to sync`}
    </span>
  );
}
