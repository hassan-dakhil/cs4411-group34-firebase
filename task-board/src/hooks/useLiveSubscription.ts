import { useEffect, useState } from "react";
import type { Unsubscribe } from "firebase/firestore";
import { DatabaseError } from "../services/db";
import type { LiveSnapshot, SnapshotHandler, SubscriptionErrorHandler } from "../services/realtime/subscriptions";
import type { LiveResult } from "../types/sync";
import { useAuth } from "../contexts/useAuth";

const NO_IDS: ReadonlySet<string> = new Set();
const NOT_SIGNED_IN = new DatabaseError("unauthenticated", "You must be signed in to load live data.");

function loading<T>(data: T): LiveResult<T> {
  return {
    data,
    status: "loading",
    error: null,
    sync: { fromCache: true, hasPendingWrites: false },
    invalidIds: [],
    pendingIds: NO_IDS,
  };
}

function ready<T>(snapshot: LiveSnapshot<T>): LiveResult<T> {
  return { ...snapshot, status: "ready", error: null };
}

type Subscribe<T> = (onNext: SnapshotHandler<T>, onError: SubscriptionErrorHandler) => Unsubscribe;

/**
 * Shared implementation of the real-time hooks. Subscribes once auth has settled and a user
 * is signed in, re-subscribes whenever `key` changes, and always unsubscribes on cleanup.
 * Results are stored with the key they belong to, so data from a previous key (for example
 * the previous group) is never returned for the current one.
 *
 * `subscribe` must be stable for a given key (wrap it in useCallback).
 */
export function useLiveSubscription<T>(
  key: string,
  initialData: T,
  subscribe: Subscribe<T>,
): LiveResult<T> {
  const { user, loading: authLoading } = useAuth();
  const scopedKey = user ? `${user.uid}:${key}` : null;
  const [state, setState] = useState<{ key: string; result: LiveResult<T> } | null>(null);

  useEffect(() => {
    if (scopedKey === null) return;
    return subscribe(
      (snapshot) => setState({ key: scopedKey, result: ready(snapshot) }),
      (error) =>
        setState((current) => ({
          key: scopedKey,
          result: {
            ...(current?.key === scopedKey ? current.result : loading(initialData)),
            status: "error",
            error,
          },
        })),
    );
    // initialData is only used as the placeholder value and must not trigger re-subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedKey, subscribe]);

  if (!authLoading && !user) return { ...loading(initialData), status: "error", error: NOT_SIGNED_IN };
  if (state === null || state.key !== scopedKey) return loading(initialData);
  return state.result;
}
