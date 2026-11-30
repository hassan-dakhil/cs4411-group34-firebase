import { onValue, ref, goOffline, goOnline } from "firebase/database";
import { disableNetwork, enableNetwork } from "firebase/firestore";
import { db, rtdb } from "../../firebase";

/**
 * Connection signals. Firestore has no public "connected" API, so the app combines:
 * - the browser's online/offline events (network adapter only),
 * - the Realtime Database's `.info/connected` (a real connection to Firebase, but only to
 *   the Realtime Database), and
 * - Firestore snapshot metadata (`fromCache`, `hasPendingWrites`) per subscription.
 */

/** Calls back with `.info/connected` now and on every change. Does not require sign-in. */
export function subscribeToRealtimeDbConnection(onChange: (connected: boolean) => void): () => void {
  return onValue(ref(rtdb, ".info/connected"), (snapshot) => onChange(snapshot.val() === true));
}

export function subscribeToBrowserOnline(onChange: (online: boolean) => void): () => void {
  const handleOnline = () => onChange(true);
  const handleOffline = () => onChange(false);
  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);
  return () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
  };
}

let simulatedOffline = false;
const simulatedListeners = new Set<(offline: boolean) => void>();

export function isSimulatedOffline(): boolean {
  return simulatedOffline;
}

export function subscribeToSimulatedOffline(onChange: (offline: boolean) => void): () => void {
  simulatedListeners.add(onChange);
  return () => {
    simulatedListeners.delete(onChange);
  };
}

let toggleQueue: Promise<void> = Promise.resolve();

/**
 * DEVELOPMENT ONLY. Disconnects (or reconnects) both Firestore and the Realtime Database for
 * reproducible offline experiments. While disconnected, Firestore serves reads from the
 * cache and queues writes; the Realtime Database runs this client's onDisconnect writes on
 * the server, exactly as if the network had dropped.
 *
 * Calls are serialized and do nothing if the state already matches: calling enableNetwork()
 * while already enabled can permanently fail the Firestore client (internal assertion b815,
 * firebase-js-sdk#9968). Only affects this tab's connection when it is the only tab of the
 * app; with several tabs, Firestore shares one connection owned by the primary tab.
 */
export function setSimulatedOffline(offline: boolean): Promise<void> {
  const run = async () => {
    if (offline === simulatedOffline) return;
    if (offline) {
      goOffline(rtdb);
      await disableNetwork(db);
    } else {
      goOnline(rtdb);
      await enableNetwork(db);
    }
    simulatedOffline = offline;
    for (const listener of simulatedListeners) listener(offline);
  };
  toggleQueue = toggleQueue.then(run, run);
  return toggleQueue;
}
