import "./sync.css";

/** Marks a document with local changes the server has not acknowledged yet. */
export function PendingBadge() {
  return (
    <span className="pending-badge" title="Saved on this device; waiting for the server">
      Waiting to sync
    </span>
  );
}
