import { useWriteTracker } from "../../hooks/useWriteTracker";
import { dismissFailedWrite } from "../../services/realtime/writeTracker";
import "./sync.css";

/** Writes the server rejected, including ones queued offline and rejected after reconnecting. */
export function WriteFailureList() {
  const { failed } = useWriteTracker();
  if (failed.length === 0) return null;

  return (
    <div className="error-banner write-failures" role="alert">
      <strong>Some changes were not saved. Firestore undid them locally.</strong>
      <ul>
        {failed.map((write) => (
          <li key={write.id}>
            {write.label}: {write.message}{" "}
            <button className="button button-tertiary" type="button" onClick={() => dismissFailedWrite(write.id)}>
              Dismiss
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
