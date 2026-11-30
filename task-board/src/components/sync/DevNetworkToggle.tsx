import { useState } from "react";
import { useConnectionStatus } from "../../hooks/useConnectionStatus";
import { setSimulatedOffline } from "../../services/realtime/connection";

/**
 * DEVELOPMENT ONLY. Disconnects Firestore and the Realtime Database from this tab for offline
 * demonstrations. Render it only behind `import.meta.env.DEV`.
 */
export function DevNetworkToggle() {
  const { simulatedOffline } = useConnectionStatus();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await setSimulatedOffline(!simulatedOffline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="button button-tertiary" type="button" disabled={busy} onClick={() => void toggle()}>
      {simulatedOffline ? "Reconnect (dev)" : "Go offline (dev)"}
    </button>
  );
}
