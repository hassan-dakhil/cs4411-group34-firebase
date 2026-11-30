import { useEffect, useState } from "react";
import { useAuth } from "../contexts/useAuth";
import { startPresence, subscribeToPresence } from "../services/presence";
import type { PresenceRecord } from "../types/sync";

const NO_RECORDS: ReadonlyMap<string, PresenceRecord> = new Map();

/**
 * Publishes the signed-in user's presence while mounted. Mount once, near the app root.
 * Switching users stops the previous user's presence before starting the next.
 * Returns the last presence error, if any.
 */
export function usePresenceTracking(): Error | null {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [error, setError] = useState<{ uid: string; error: Error } | null>(null);

  useEffect(() => {
    if (uid === null) return;
    const stop = startPresence(uid, (caught) => setError({ uid, error: caught }));
    return () => {
      void stop();
    };
  }, [uid]);

  return error !== null && error.uid === uid ? error.error : null;
}

/** Live presence for the given users. A user has no record until their connections have loaded. */
export function usePresence(uids: readonly string[]): {
  records: ReadonlyMap<string, PresenceRecord>;
  error: Error | null;
} {
  const { user } = useAuth();
  const key = user ? [...new Set(uids)].sort().join(",") : null;
  const [state, setState] = useState<{
    key: string;
    records: ReadonlyMap<string, PresenceRecord>;
    error: Error | null;
  } | null>(null);

  useEffect(() => {
    if (key === null || key === "") return;
    return subscribeToPresence(
      key.split(","),
      (records) => setState({ key, records, error: null }),
      (caught) => setState((current) => ({
        key,
        records: current?.key === key ? current.records : NO_RECORDS,
        error: caught,
      })),
    );
  }, [key]);

  if (state === null || state.key !== key) return { records: NO_RECORDS, error: null };
  return { records: state.records, error: state.error };
}
