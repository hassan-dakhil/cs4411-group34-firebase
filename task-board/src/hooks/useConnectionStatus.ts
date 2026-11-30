import { useEffect, useState } from "react";
import {
  isSimulatedOffline,
  subscribeToBrowserOnline,
  subscribeToRealtimeDbConnection,
  subscribeToSimulatedOffline,
} from "../services/realtime/connection";
import type { ConnectionStatus } from "../types/sync";

/** Browser, Realtime Database and simulated-offline state, updated live. */
export function useConnectionStatus(): ConnectionStatus {
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);
  const [realtimeDbConnected, setRealtimeDbConnected] = useState<boolean | null>(null);
  const [simulatedOffline, setSimulatedOffline] = useState(isSimulatedOffline);

  useEffect(() => {
    const unsubscribes = [
      subscribeToBrowserOnline(setBrowserOnline),
      subscribeToRealtimeDbConnection(setRealtimeDbConnected),
      subscribeToSimulatedOffline(setSimulatedOffline),
    ];
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, []);

  return { browserOnline, realtimeDbConnected, simulatedOffline };
}
