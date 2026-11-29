import { signOut } from "firebase/auth";
import { get, goOffline, goOnline, push, ref, remove, serverTimestamp as rtdbServerTimestamp, set } from "firebase/database";
import { getDocFromCache, getDocFromServer, serverTimestamp, setDoc, waitForPendingWrites } from "firebase/firestore";
import { app, auth, db, rtdb } from "../firebase";
import { signOutUser } from "../services/auth";
import { createGroup, createTask, getGroupTasks, parseTask, updateTask } from "../services/db";
import { taskDoc } from "../services/db/paths";
import { createPresenceConnection, startPresence, stopPresence, subscribeToPresence } from "../services/presence";
import type { PresenceConnection } from "../services/presence";
import { setSimulatedOffline } from "../services/realtime/connection";
import { subscribeToGroupTasks, subscribeToMyGroups } from "../services/realtime/subscriptions";
import type { LiveSnapshot } from "../services/realtime/subscriptions";
import { dismissFailedWrite, getWriteTrackerState, subscribeToWriteTracker, trackWrite } from "../services/realtime/writeTracker";
import type { TaskRecord } from "../types/firestore";
import type { FailedWrite, PresenceRecord } from "../types/sync";
import type { CheckResult, CheckStatus } from "./databaseChecks";
import { assertEmulatorsReady } from "./emulatorGuard";
import { signInAs, writeSyntheticProfile } from "./emulatorAccounts";
import type { SyntheticAccount } from "./emulatorAccounts";
import { adminReadRealtimeDb, adminUpdateDocument, realtimeDbNamespace } from "./emulatorRest";
import { runMembershipCleanupChecks } from "./membershipCleanupChecks";
import { openSecondClient } from "./secondClient";
import type { SecondClient } from "./secondClient";
import type { Logger } from "./seedRunner";

/**
 * DEVELOPMENT ONLY. Exercises real-time listeners, offline writes, concurrent edits and
 * presence against the emulators. "Offline" means Firestore's disableNetwork() and the
 * Realtime Database's goOffline(), which behave like a dropped connection for this client.
 * Firestore edits from "another client" are admin REST writes (see emulatorRest.ts);
 * presence and concurrent-assignment checks use a real second client (secondClient.ts).
 * Uses its own accounts and groups, and always reconnects before finishing.
 */

const OWNER: SyntheticAccount = { key: "sync-owner", displayName: "Sync Owner", email: "sync-owner@example.test" };
const MEMBER: SyntheticAccount = { key: "sync-member", displayName: "Sync Member", email: "sync-member@example.test" };
const TIMEOUT_MS = 8000;
const SETTLE_MS = 750;

class SkipCheck extends Error {}

function describe(error: unknown): string {
  if (error instanceof Error && "code" in error) return `${String(error.code)}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reconnects and lets the watch stream settle before the next check. Toggling
 * disableNetwork()/enableNetwork() again within milliseconds, while listeners are being
 * added and removed, tripped an internal assertion in Firestore 13.4.0 (ID b815), after
 * which the Firestore instance is unusable until the page reloads.
 */
async function settleOnline(): Promise<void> {
  await setSimulatedOffline(false);
  goOnline(rtdb);
  await waitForPendingWrites(db);
  await delay(SETTLE_MS);
}

/** Resolves with the first task snapshot that matches, then unsubscribes. */
function waitForTasks(
  groupId: string,
  label: string,
  matches: (snapshot: LiveSnapshot<TaskRecord[]>) => boolean,
): Promise<LiveSnapshot<TaskRecord[]>> {
  return new Promise((resolve, reject) => {
    let finished = false;
    let unsubscribe = () => {};
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      unsubscribe();
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error(`timed out waiting for ${label}`))), TIMEOUT_MS);
    unsubscribe = subscribeToGroupTasks(
      groupId,
      (snapshot) => {
        if (matches(snapshot)) finish(() => resolve(snapshot));
      },
      (error) => finish(() => reject(error)),
    );
    if (finished) unsubscribe();
  });
}

async function poll<T>(label: string, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label} (last value: ${JSON.stringify(value)})`);
    await delay(200);
  }
}

function waitForFailedWrite(label: string): Promise<FailedWrite> {
  return new Promise((resolve, reject) => {
    const find = () => getWriteTrackerState().failed.find((item) => item.label === label);
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`timed out waiting for "${label}" to be reported as failed`));
    }, TIMEOUT_MS);
    const unsubscribe = subscribeToWriteTracker(() => {
      const failed = find();
      if (!failed) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(failed);
    });
    const already = find();
    if (already) {
      clearTimeout(timer);
      unsubscribe();
      resolve(already);
    }
  });
}

/** Tracks whether a promise has settled without awaiting it. */
function watch(promise: Promise<unknown>): { readonly settled: boolean } {
  const state = { settled: false };
  promise.then(
    () => (state.settled = true),
    () => (state.settled = true),
  );
  return state;
}

async function serverTask(groupId: string, taskId: string): Promise<TaskRecord> {
  const task = parseTask(await getDocFromServer(taskDoc(groupId, taskId)));
  assert(task !== null, "task is missing or invalid on the server");
  return task;
}

async function expectRtdbDenied(operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
  } catch (error) {
    if (String(error).includes("PERMISSION_DENIED")) return;
    throw new Error(`expected PERMISSION_DENIED, got ${describe(error)}`, { cause: error });
  }
  throw new Error("expected database.rules.json to deny the write, but it succeeded");
}

/** IDs of the user's connection records, read with admin access (not this client's cache). */
async function connectionIds(uid: string): Promise<string[]> {
  const value = await adminReadRealtimeDb(`status/${uid}/connections`);
  return typeof value === "object" && value !== null ? Object.keys(value) : [];
}

function connectedAt(value: unknown): unknown {
  return typeof value === "object" && value !== null && "connectedAt" in value ? value.connectedAt : null;
}

/** Resolves with the first presence record from subscribeToPresence() that matches. */
function waitForPresence(uid: string, label: string, matches: (record: PresenceRecord) => boolean): Promise<PresenceRecord> {
  return new Promise((resolve, reject) => {
    let finished = false;
    let unsubscribe = () => {};
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      unsubscribe();
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error(`timed out waiting for presence: ${label}`))), TIMEOUT_MS);
    unsubscribe = subscribeToPresence(
      [uid],
      (records) => {
        const record = records.get(uid);
        if (record && matches(record)) finish(() => resolve(record));
      },
      (error) => finish(() => reject(error)),
    );
    if (finished) unsubscribe();
  });
}

/** Same as waitForPresence, but observed from the second client (used while this one is offline). */
async function waitForSecondClientPresence(
  client: SecondClient,
  uid: string,
  matches: (record: PresenceRecord) => boolean,
): Promise<PresenceRecord> {
  return poll(
    "presence seen by the second client",
    async () => {
      const count = (await get(ref(client.rtdb, `status/${uid}/connections`))).size;
      const record: PresenceRecord = { uid, state: count > 0 ? "online" : "offline", connectionCount: count };
      return record;
    },
    matches,
  );
}

export async function runSyncChecks(log: Logger): Promise<CheckResult[]> {
  await assertEmulatorsReady();
  const results: CheckResult[] = [];
  const expectedNamespace = `${app.options.projectId ?? ""}-default-rtdb`;
  if (realtimeDbNamespace() !== expectedNamespace) {
    log(
      `WARNING: VITE_FIREBASE_DATABASE_URL uses namespace "${realtimeDbNamespace()}", but the emulator only ` +
        `applies database.rules.json to "${expectedNamespace}". Presence rule checks will fail.`,
    );
  }

  async function check(name: string, run: () => Promise<string>): Promise<void> {    try {
      const detail = await run();
      results.push({ name, status: "pass", detail });
      log(`PASS  ${name}: ${detail}`);
    } catch (error) {
      const status: CheckStatus = error instanceof SkipCheck ? "skip" : "fail";
      results.push({ name, status, detail: describe(error) });
      log(`${status.toUpperCase()}  ${name}: ${describe(error)}`);
    } finally {
      await settleOnline();
    }
  }

  const memberUid = await signInAs(MEMBER);
  await writeSyntheticProfile(memberUid, MEMBER);
  const ownerUid = await signInAs(OWNER);
  await writeSyntheticProfile(ownerUid, OWNER);
  const groupId = await createGroup({ name: `Sync checks ${new Date().toISOString()}`, memberIds: [memberUid] });
  const taskId = await createTask(groupId, { title: "Sync check task", description: "Original description" });
  const taskPath = `groups/${groupId}/tasks/${taskId}`;
  const groupPath = `groups/${groupId}`;
  const titleOf = (snapshot: LiveSnapshot<TaskRecord[]>) => snapshot.data.find((task) => task.id === taskId)?.title;
  log(`Group ${groupId}, task ${taskId}.`);

  await check("Offline writes apply locally and sync on reconnection", async () => {
    await waitForTasks(groupId, "the task from the server", (snapshot) => !snapshot.sync.fromCache && titleOf(snapshot) !== undefined);
    await setSimulatedOffline(true);
    const write = updateTask(groupId, taskId, { title: "Edited offline" });
    const progress = watch(write);
    const local = await waitForTasks(groupId, "the offline edit in the listener", (snapshot) => titleOf(snapshot) === "Edited offline");
    assert(local.sync.fromCache, "offline snapshot was not marked fromCache");
    assert(local.sync.hasPendingWrites && local.pendingIds.has(taskId), "task was not marked as having pending writes");
    await delay(500);
    assert(!progress.settled, "the write promise settled while offline");
    await setSimulatedOffline(false);
    await write;
    const synced = await waitForTasks(
      groupId,
      "the acknowledged edit",
      (snapshot) => !snapshot.sync.fromCache && !snapshot.pendingIds.has(taskId) && titleOf(snapshot) === "Edited offline",
    );
    assert(!synced.sync.hasPendingWrites, "snapshot still has pending writes");
    assert((await serverTask(groupId, taskId)).title === "Edited offline", "server does not have the offline edit");
    return "listener showed fromCache + pending, promise stayed unsettled, server had the edit after reconnecting";
  });

  await check("Unsubscribed listeners stop receiving updates", async () => {
    let calls = 0;
    const unsubscribe = subscribeToGroupTasks(groupId, () => (calls += 1), () => {});
    await poll("the first callback", async () => calls, (count) => count > 0);
    unsubscribe();
    const before = calls;
    await updateTask(groupId, taskId, { title: "Edited after unsubscribe" });
    await waitForTasks(groupId, "the edit in a separate listener", (snapshot) => titleOf(snapshot) === "Edited after unsubscribe");
    await delay(300);
    assert(calls === before, `received ${calls - before} callback(s) after unsubscribing`);
    return "a second listener saw the edit; the unsubscribed one did not";
  });

  await check("Concurrent edits to different fields are both kept", async () => {
    await setSimulatedOffline(true);
    const write = updateTask(groupId, taskId, { title: "Title from this client" });
    await adminUpdateDocument(taskPath, { description: "Description from the other client" });
    await setSimulatedOffline(false);
    await write;
    const task = await serverTask(groupId, taskId);
    assert(task.title === "Title from this client", `title is "${task.title}"`);
    assert(task.description === "Description from the other client", `description is "${task.description}"`);
    return "updateDoc sends only the changed field, so neither edit was lost";
  });

  await check("Concurrent edits to the same field: last write to reach the server wins", async () => {
    await setSimulatedOffline(true);
    const write = updateTask(groupId, taskId, { title: "Offline client title" });
    await adminUpdateDocument(taskPath, { title: "Online client title" });
    await setSimulatedOffline(false);
    await write;
    const task = await serverTask(groupId, taskId);
    assert(task.title === "Offline client title", `title is "${task.title}"`);
    return "the online edit was saved first and then overwritten when the offline edit arrived";
  });

  await check("Contrast: a full-document overwrite discards the other client's field", async () => {
    const cached = await getDocFromCache(taskDoc(groupId, taskId));
    const stale = cached.data();
    assert(stale !== undefined, "task is not in the cache");
    await setSimulatedOffline(true);
    const write = setDoc(taskDoc(groupId, taskId), { ...stale, title: "Overwritten title", updatedAt: serverTimestamp() });
    await adminUpdateDocument(taskPath, { description: "Lost description" });
    await setSimulatedOffline(false);
    await write;
    const task = await serverTask(groupId, taskId);
    assert(task.description !== "Lost description", "the other client's description survived");
    return `description reverted to "${task.description}"; this is why the services use updateDoc`;
  });

  await check("Listeners receive changes made by another client", async () => {
    const seen = waitForTasks(
      groupId,
      "the other client's edit",
      (snapshot) => snapshot.data.find((task) => task.id === taskId)?.description === "Edited by another client",
    );
    await delay(300);
    await adminUpdateDocument(taskPath, { description: "Edited by another client" });
    await seen;
    return "a write from a second client appeared in the open listener";
  });

  await check("Listening to a group the user cannot read reports permission-denied", async () => {
    const message = await waitForTasks("group-that-does-not-exist", "a permission error", () => false).then(
      () => "",
      (error: unknown) => describe(error),
    );
    assert(message.startsWith("permission-denied"), `got "${message}"`);
    return message;
  });

  // Firestore does not promise to cancel an open listener when only the document its rules
  // depend on (the group) changes, so the app relies on the live groups query instead: the
  // group stops matching `memberIds array-contains uid` and is dropped from the dashboard.
  await check("Removing a member: rules deny access and the live groups query drops the group", async () => {
    await signInAs(MEMBER);
    let groupVisible = false;
    let groupsError = "";
    const stopGroups = subscribeToMyGroups(
      (snapshot) => (groupVisible = snapshot.data.some((group) => group.id === groupId)),
      (error) => (groupsError = describe(error)),
    );
    const listenerEvents: string[] = [];
    const stopTasks = subscribeToGroupTasks(
      groupId,
      (snapshot) => listenerEvents.push(`snapshot (description "${snapshot.data.find((task) => task.id === taskId)?.description ?? "-"}")`),
      (error) => listenerEvents.push(`error ${describe(error)}`),
    );
    try {
      await poll("the group in the member's live groups", async () => groupVisible, (visible) => visible);
      await poll("the member's first task snapshot", async () => listenerEvents.length, (count) => count > 0);
      listenerEvents.length = 0;
      await adminUpdateDocument(groupPath, { memberIds: [ownerUid] });
      await poll("the group to leave the member's live groups", async () => groupVisible, (visible) => !visible);
      assert(groupsError === "", `groups listener failed: ${groupsError}`);
      await adminUpdateDocument(taskPath, { description: "Changed after removal" });
      await delay(2000);
      log(`  Observed: the removed member's open task listener got ${listenerEvents.join("; ") || "no callbacks"}.`);
      const read = await getGroupTasks(groupId).then(() => "allowed", (error: unknown) => describe(error));
      assert(read.startsWith("permission-denied"), `one-shot task read: ${read}`);
      const write = await updateTask(groupId, taskId, { title: "Edit by removed member" }).then(
        () => "allowed",
        (error: unknown) => describe(error),
      );
      assert(write.startsWith("permission-denied"), `task write: ${write}`);
      return "group dropped from live groups; task read and write denied by firestore.rules";
    } finally {
      stopGroups();
      stopTasks();
      await adminUpdateDocument(groupPath, { memberIds: [ownerUid, memberUid] });
      await signInAs(OWNER);
    }
  });

  await check("A write rejected after reconnecting is reported with its task", async () => {
    const label = 'Saving "Sync check task" (rejection check)';
    await signInAs(MEMBER);
    try {
      await setSimulatedOffline(true);
      trackWrite(label, updateTask(groupId, taskId, { title: "Edit that will be rejected" }));
      assert(getWriteTrackerState().pending.some((item) => item.label === label), "write is not tracked as pending");
      await adminUpdateDocument(groupPath, { memberIds: [ownerUid] });
      await setSimulatedOffline(false);
      const failed = await waitForFailedWrite(label);
      dismissFailedWrite(failed.id);
      assert(/permission/i.test(failed.message), `failure message is "${failed.message}"`);
      const cached = await getDocFromCache(taskDoc(groupId, taskId)).then(
        (snapshot) => snapshot.data()?.title,
        () => undefined,
      );
      assert(cached !== "Edit that will be rejected", "the rejected edit is still in the local cache");
      return `reported "${failed.label}": ${failed.message}; local change rolled back`;
    } finally {
      await adminUpdateDocument(groupPath, { memberIds: [ownerUid, memberUid] });
      await signInAs(OWNER);
    }
  });

  const ownConnections = ref(rtdb, `status/${ownerUid}/connections`);
  const memberConnections = ref(rtdb, `status/${memberUid}/connections`);
  const connection = () => ({ connectedAt: rtdbServerTimestamp() });
  const ownIds = () => connectionIds(ownerUid);

  await check("Presence rules: own connection records only, with exactly a server connectedAt", async () => {
    const probe = push(ownConnections);
    await set(probe, connection());
    await remove(probe);
    await expectRtdbDenied(() => set(push(ownConnections), { ...connection(), device: "laptop" }));
    await expectRtdbDenied(() => set(push(ownConnections), { connectedAt: Date.now() }));
    await expectRtdbDenied(() => set(push(ownConnections), { connectedAt: "now" }));
    await expectRtdbDenied(() => set(push(ownConnections), { device: "laptop" }));
    await expectRtdbDenied(() => set(ref(rtdb, `status/${ownerUid}`), { state: "online", lastChanged: rtdbServerTimestamp() }));
    await expectRtdbDenied(() => set(ref(rtdb, `status/${ownerUid}/state`), "online"));
    await expectRtdbDenied(() => set(ownConnections, null));
    await expectRtdbDenied(() => set(push(memberConnections), connection()));
    const other = await openSecondClient(MEMBER);
    const otherTab = createPresenceConnection(other.rtdb, other.uid, () => {});
    try {
      const [id] = await poll("the member's connection", () => connectionIds(memberUid), (ids) => ids.length === 1);
      await expectRtdbDenied(() => remove(ref(rtdb, `status/${memberUid}/connections/${id}`)));
      await expectRtdbDenied(() => set(ref(rtdb, `status/${memberUid}/connections/${id}/connectedAt`), rtdbServerTimestamp()));
      const visible = await get(memberConnections);
      assert(visible.size === 1, `reading the member's connections returned ${visible.size} records`);
    } finally {
      await otherTab.stop();
      await other.close();
    }
    return (
      "own record created and removed; extra field, client time, non-number, missing connectedAt, old status " +
      "fields and wiping all connections denied; creating, removing or editing another user's records denied; reading allowed"
    );
  });

  await check("Two connections for one user: each is removed on its own disconnect, and both reconnect", async () => {
    const errors: Error[] = [];
    const onError = (error: Error) => errors.push(error);
    const second = await openSecondClient(OWNER);
    const tabA = createPresenceConnection(rtdb, ownerUid, onError);
    let tabB: PresenceConnection | null = null;
    try {
      const [idA] = await poll("tab A's connection", ownIds, (ids) => ids.length === 1);
      tabB = createPresenceConnection(second.rtdb, ownerUid, onError);
      const both = await poll("tab B's connection", ownIds, (ids) => ids.length === 2);
      const idB = both.find((id) => id !== idA) ?? "";
      const record = await adminReadRealtimeDb(`status/${ownerUid}/connections/${idB}`);
      assert(typeof connectedAt(record) === "number", `connectedAt is ${JSON.stringify(record)}`);
      const two = await waitForPresence(ownerUid, "2 connections", (presence) => presence.connectionCount === 2);
      assert(two.state === "online", "two connections were not reported as online");

      goOffline(rtdb);
      await poll("only tab A's record to be removed", ownIds, (ids) => ids.length === 1 && ids[0] === idB);
      const stillOnline = await waitForSecondClientPresence(second, ownerUid, (presence) => presence.connectionCount === 1);
      assert(stillOnline.state === "online", "the user was not online with one connection left");

      goOffline(second.rtdb);
      await poll("no records", ownIds, (ids) => ids.length === 0);

      goOnline(rtdb);
      const [idA2] = await poll("a new record for tab A", ownIds, (ids) => ids.length === 1);
      assert(idA2 !== idA && idA2 !== idB, "reconnecting reused an old connection ID");
      assert(typeof connectedAt(await adminReadRealtimeDb(`status/${ownerUid}/connections/${idA2}`)) === "number", "new record is invalid");
      goOnline(second.rtdb);
      await poll("a new record for tab B", ownIds, (ids) => ids.length === 2);
      await delay(SETTLE_MS);
      assert((await ownIds()).length === 2, "reconnecting created more than one record per tab");
    } finally {
      await tabA.stop();
      await tabB?.stop();
      await second.close();
    }
    await poll("no records after both tabs stop", ownIds, (ids) => ids.length === 0);
    const offline = await waitForPresence(ownerUid, "offline", (presence) => presence.connectionCount === 0);
    assert(offline.state === "offline", "no connections was not reported as offline");
    assert(errors.length === 0, `presence errors: ${errors.map((error) => error.message).join("; ")}`);
    return "2 records → closing tab A removed only A's (still online) → closing B left 0 (offline) → each reconnect made one new valid record";
  });

  await check("startPresence/stopPresence are safe to call repeatedly", async () => {
    const stop = startPresence(ownerUid, () => {});
    try {
      assert(startPresence(ownerUid, () => {}) === stop, "a second startPresence() call started another session");
      await poll("one record", ownIds, (ids) => ids.length === 1);
      await delay(SETTLE_MS);
      assert((await ownIds()).length === 1, "repeated startPresence() created more than one record");
    } finally {
      await stopPresence();
      await stopPresence();
      await stop();
    }
    await poll("no records after stopping", ownIds, (ids) => ids.length === 0);
    return "second start reused the session (1 record); three stop calls removed it without errors";
  });

  await check("Stopped presence is not recreated by a reconnect or a late callback", async () => {
    startPresence(ownerUid, () => {});
    await poll("one record", ownIds, (ids) => ids.length === 1);
    await stopPresence();
    await poll("no records", ownIds, (ids) => ids.length === 0);
    goOffline(rtdb);
    await delay(300);
    goOnline(rtdb);
    await delay(1000);
    assert((await ownIds()).length === 0, "a record reappeared after reconnecting");
    startPresence(ownerUid, () => {});
    await stopPresence();
    await delay(1500);
    assert((await ownIds()).length === 0, "stopping before registration finished still left a record");
    return "no record after a reconnect, or when stopped before the first registration completed";
  });

  await check("signOutUser() removes only this tab's connection", async () => {
    const second = await openSecondClient(OWNER);
    const otherTab = createPresenceConnection(second.rtdb, ownerUid, () => {});
    try {
      const [otherId] = await poll("the other tab's record", ownIds, (ids) => ids.length === 1);
      startPresence(ownerUid, () => {});
      await poll("this tab's record", ownIds, (ids) => ids.length === 2);
      await signOutUser();
      const left = await ownIds();
      assert(left.length === 1 && left[0] === otherId, `records after sign-out: ${JSON.stringify(left)}`);
      await delay(SETTLE_MS);
      assert((await ownIds()).length === 1, "this tab's record came back after signing out");
    } finally {
      await otherTab.stop();
      await second.close();
      await signInAs(OWNER);
    }
    return "this tab's record was gone when signOutUser() resolved; the other tab's record (same user) remained";
  });

  await runMembershipCleanupChecks(check, log, ownerUid, memberUid);

  log("The check group is left in place for inspection; use Clear emulator data to remove it.");
  await signOut(auth);
  return results;
}
