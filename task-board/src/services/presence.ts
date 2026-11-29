import { onDisconnect, onValue, push, ref, remove, serverTimestamp, set } from "firebase/database";
import type { Database, DatabaseReference } from "firebase/database";
import { rtdb } from "../firebase";
import type { PresenceRecord } from "../types/sync";
import { addSignOutHandler } from "./auth";
import { requireId } from "./db/validation";

/**
 * Per-connection online presence in the Realtime Database:
 *
 *   /status/{uid}/connections/{connectionId} = { connectedAt: <server time> }
 *
 * Every open tab or device adds its own connection record and the server removes it with
 * onDisconnect when that connection drops, so closing one tab never affects another. A user
 * is online while at least one record exists. There is no separate online/offline field.
 * database.rules.json allows users to write only their own records, with exactly
 * `connectedAt`, set to the server's time.
 */

/** Sign-out should not hang if the client is offline and the final removal cannot be sent. */
const STOP_TIMEOUT_MS = 2000;

function connectionsRef(database: Database, uid: string): DatabaseReference {
  return ref(database, `status/${requireId(uid, "uid")}/connections`);
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

export interface PresenceConnection {
  /** Removes this connection's record and stops reconnecting. Safe to call more than once. */
  stop(): Promise<void>;
}

/**
 * Maintains one connection record for `uid` on `database`. Must be called while signed in as
 * `uid`. Each time the database (re)connects, a new record is created: the onDisconnect
 * removal is registered first and the record is written only after the server accepts it,
 * so the server can always clean up after this connection. Callbacks from an older
 * connection attempt, or arriving after stop(), never write a record.
 *
 * The app uses startPresence(); this lower-level form exists so checks can run several
 * independent connections for one user.
 */
export function createPresenceConnection(
  database: Database,
  uid: string,
  onError: (error: Error) => void,
): PresenceConnection {
  const connections = connectionsRef(database, uid);
  let active = true;
  let attempt = 0;
  let current: DatabaseReference | null = null;

  const stopListening = onValue(ref(database, ".info/connected"), (snapshot) => {
    if (!active || snapshot.val() !== true) return;
    const thisAttempt = ++attempt;
    const connection = push(connections);
    const disconnect = onDisconnect(connection);
    disconnect
      .remove()
      .then(() => {
        if (!active || thisAttempt !== attempt) return disconnect.cancel();
        current = connection;
        return set(connection, { connectedAt: serverTimestamp() });
      })
      .catch((error: unknown) => {
        if (active) onError(toError(error));
      });
  });

  async function stop(): Promise<void> {
    if (!active) return;
    active = false;
    stopListening();
    const connection = current;
    current = null;
    if (connection === null) return;
    await withTimeout(
      Promise.all([onDisconnect(connection).cancel(), remove(connection)]),
      STOP_TIMEOUT_MS,
    );
  }

  return { stop };
}

let session: { uid: string; stop: () => Promise<void> } | null = null;

/**
 * Publishes the signed-in user's presence from this tab. Calling it again for the same user
 * returns the existing session instead of opening a second connection; calling it for a
 * different user stops the previous session first.
 *
 * The returned stop function (also stopPresence()) is registered with the auth service's
 * sign-out handlers, so signOutUser() removes this tab's record while still authenticated.
 */
export function startPresence(uid: string, onError: (error: Error) => void): () => Promise<void> {
  if (session !== null && session.uid === uid) return session.stop;
  if (session !== null) void session.stop();

  const connection = createPresenceConnection(rtdb, uid, onError);
  const removeSignOutHandler = addSignOutHandler(() => stop());

  async function stop(): Promise<void> {
    if (session?.stop === stop) session = null;
    removeSignOutHandler();
    await connection.stop();
  }

  session = { uid, stop };
  return stop;
}

/** Stops this tab's presence session, if any. Safe to call more than once. */
export function stopPresence(): Promise<void> {
  return session === null ? Promise.resolve() : session.stop();
}

function parsePresence(uid: string, connectionCount: number): PresenceRecord {
  return { uid, state: connectionCount > 0 ? "online" : "offline", connectionCount };
}

/**
 * Listens to each given user's connections (one listener per user, rather than reading all
 * of `/status`). Calls back with the latest record for every user each time one changes.
 */
export function subscribeToPresence(
  uids: readonly string[],
  onChange: (records: ReadonlyMap<string, PresenceRecord>) => void,
  onError: (error: Error) => void,
): () => void {
  const records = new Map<string, PresenceRecord>();
  const unsubscribes = [...new Set(uids)].map((uid) =>
    onValue(
      connectionsRef(rtdb, uid),
      (snapshot) => {
        records.set(uid, parsePresence(uid, snapshot.size));
        onChange(new Map(records));
      },
      onError,
    ),
  );
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
