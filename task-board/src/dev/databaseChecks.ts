import { FirebaseError } from "firebase/app";
import { signOut } from "firebase/auth";
import {
  Timestamp,
  deleteDoc,
  doc,
  getDocFromCache,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { auth } from "../firebase";
import { TITLE_MAX_LENGTH, UNASSIGNED } from "../constants/firestore";
import type { TaskStatus } from "../types/firestore";
import {
  DatabaseError,
  addGroupMember,
  assignTask,
  createGroup,
  createTask,
  deleteTask,
  getGroup,
  getGroupTasks,
  getMyGroups,
  getOverdueTasks,
  getTask,
  getTasksByAssignee,
  getTasksByStatus,
  getTasksDueBetween,
  getUserProfiles,
  parseTask,
  removeGroupMember,
  renameGroup,
  setTaskDueDate,
  setTaskStatus,
  updateTask,
} from "../services/db";
import type { DatabaseErrorCode } from "../services/db";
import { groupDoc, groupsCollection, taskDoc, tasksCollection } from "../services/db/paths";
import { assertEmulatorsReady } from "./emulatorGuard";
import { signInAs, writeSyntheticProfile } from "./emulatorAccounts";
import type { SyntheticAccount } from "./emulatorAccounts";
import type { Logger } from "./seedRunner";

/**
 * DEVELOPMENT ONLY. Exercises the service layer and the deployed security rules against the
 * emulators. Uses its own accounts and groups and deletes the groups and tasks it creates.
 * The Firestore emulator does not require composite indexes, so these checks verify query
 * results, not index coverage.
 */

export type CheckStatus = "pass" | "fail" | "skip";

export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

const OWNER: SyntheticAccount = { key: "owner", displayName: "Check Owner", email: "check-owner@example.test" };
const OTHER: SyntheticAccount = { key: "other", displayName: "Check Member", email: "check-member@example.test" };
const DAY_MS = 24 * 60 * 60 * 1000;

class SkipCheck extends Error {}

function describe(error: unknown): string {
  if (error instanceof DatabaseError || error instanceof FirebaseError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sameIds(actual: readonly string[], expected: readonly string[], label: string): void {
  assert(
    actual.length === expected.length && actual.every((id, index) => id === expected[index]),
    `${label}: expected [${expected.join(", ")}], got [${actual.join(", ")}]`,
  );
}

async function expectDatabaseError(code: DatabaseErrorCode, operation: () => Promise<unknown>): Promise<string> {
  try {
    await operation();
  } catch (error) {
    if (error instanceof DatabaseError && error.code === code) return `rejected with ${code}`;
    throw new Error(`expected ${code}, got ${describe(error)}`, { cause: error });
  }
  throw new Error(`expected ${code}, but the operation succeeded`);
}

/** For raw SDK calls that bypass the service layer, so only the rules can reject them. */
async function expectRulesDenied(operation: () => Promise<unknown>): Promise<string> {
  try {
    await operation();
  } catch (error) {
    if (error instanceof FirebaseError && error.code === "permission-denied") {
      return "rejected by firestore.rules";
    }
    throw new Error(`expected permission-denied, got ${describe(error)}`, { cause: error });
  }
  throw new Error("expected the rules to deny the request, but it succeeded");
}

function validRawTask(createdBy: string): Record<string, unknown> {
  return {
    title: "Raw rules check",
    description: "",
    status: "todo",
    assigneeId: UNASSIGNED,
    dueDate: null,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function runDatabaseChecks(log: Logger): Promise<CheckResult[]> {
  await assertEmulatorsReady();
  const results: CheckResult[] = [];

  async function check(name: string, run: () => Promise<string>): Promise<void> {
    try {
      const detail = await run();
      results.push({ name, status: "pass", detail });
      log(`PASS  ${name}: ${detail}`);
    } catch (error) {
      const status: CheckStatus = error instanceof SkipCheck ? "skip" : "fail";
      results.push({ name, status, detail: describe(error) });
      log(`${status.toUpperCase()}  ${name}: ${describe(error)}`);
    }
  }

  const otherUid = await signInAs(OTHER);
  await writeSyntheticProfile(otherUid, OTHER);
  await signOut(auth);

  await check("Signed-out service calls are rejected", () =>
    expectDatabaseError("unauthenticated", () => createGroup({ name: "Should fail" })),
  );

  const ownerUid = await signInAs(OWNER);
  await writeSyntheticProfile(ownerUid, OWNER);
  let groupId = "";
  let taskId = "";

  await check("createGroup takes ownerId from the signed-in user", async () => {
    groupId = await createGroup({ name: `Checks ${new Date().toISOString()}` });
    const group = await getGroup(groupId);
    assert(group !== null, "group was not readable after creation");
    assert(group.ownerId === ownerUid, `ownerId is ${group.ownerId}`);
    sameIds(group.memberIds, [ownerUid], "memberIds");
    assert(group.createdAt instanceof Timestamp, "createdAt is not a Timestamp");
    return `group ${groupId}`;
  });

  await check("createGroup rejects a blank name", () =>
    expectDatabaseError("invalid-argument", () => createGroup({ name: "   " })),
  );

  await check("createGroup rejects members without a profile", () =>
    expectDatabaseError("invalid-argument", () => createGroup({ name: "Bad members", memberIds: ["no-such-user"] })),
  );

  await check("getMyGroups returns the user's groups", async () => {
    const { items } = await getMyGroups();
    assert(items.some((group) => group.id === groupId), "new group missing from getMyGroups");
    return `${items.length} group(s)`;
  });

  await check("Rules reject a groups query without the memberIds filter", () =>
    expectRulesDenied(() => getDocs(groupsCollection())),
  );

  await check("Rules report a missing group as permission-denied", () =>
    expectDatabaseError("permission-denied", () => getGroup("group-that-does-not-exist")),
  );

  await check("createTask applies defaults and takes createdBy from the user", async () => {
    taskId = await createTask(groupId, { title: "  Default task  " });
    const task = await getTask(groupId, taskId);
    assert(task !== null, "task was not readable after creation");
    assert(task.title === "Default task", `title is "${task.title}"`);
    assert(task.status === "todo", `status is ${task.status}`);
    assert(task.assigneeId === UNASSIGNED, `assigneeId is "${task.assigneeId}"`);
    assert(task.dueDate === null, "dueDate is not null");
    assert(task.description === "", "description is not empty");
    assert(task.createdBy === ownerUid, `createdBy is ${task.createdBy}`);
    assert(task.createdAt instanceof Timestamp && task.updatedAt instanceof Timestamp, "timestamps missing");
    return `task ${taskId}`;
  });

  await check(`Titles of exactly ${TITLE_MAX_LENGTH} characters are accepted`, async () => {
    const id = await createTask(groupId, { title: "a".repeat(TITLE_MAX_LENGTH) });
    return `task ${id}`;
  });

  await check(`Service rejects a ${TITLE_MAX_LENGTH + 1}-character title`, () =>
    expectDatabaseError("invalid-argument", () => createTask(groupId, { title: "a".repeat(TITLE_MAX_LENGTH + 1) })),
  );

  await check('Rules accept assigneeId "" and dueDate null', async () => {
    await setDoc(doc(tasksCollection(groupId)), validRawTask(ownerUid));
    return "raw write accepted";
  });

  await check(`Rules reject a ${TITLE_MAX_LENGTH + 1}-character title`, () =>
    expectRulesDenied(() =>
      setDoc(doc(tasksCollection(groupId)), { ...validRawTask(ownerUid), title: "a".repeat(TITLE_MAX_LENGTH + 1) }),
    ),
  );

  await check("Rules reject fields outside the schema", () =>
    expectRulesDenied(() => setDoc(doc(tasksCollection(groupId)), { ...validRawTask(ownerUid), priority: "high" })),
  );

  await check('Rules reject the display label "To Do" as a status', () =>
    expectRulesDenied(() => setDoc(doc(tasksCollection(groupId)), { ...validRawTask(ownerUid), status: "To Do" })),
  );

  await check("Service rejects an invalid status", () =>
    expectDatabaseError("invalid-argument", () =>
      createTask(groupId, { title: "Bad status", status: "To Do" as unknown as TaskStatus }),
    ),
  );

  await check("Assignees must be group members", () =>
    expectDatabaseError("invalid-argument", () => assignTask(groupId, taskId, otherUid)),
  );

  await check("addGroupMember then assignTask", async () => {
    await addGroupMember(groupId, otherUid);
    await assignTask(groupId, taskId, otherUid);
    const task = await getTask(groupId, taskId);
    assert(task?.assigneeId === otherUid, "assignee was not saved");
    return "assigned to the new member";
  });

  await check("setTaskStatus and setTaskDueDate", async () => {
    const due = new Date(Date.now() - 2 * DAY_MS);
    await setTaskStatus(groupId, taskId, "in_progress");
    await setTaskDueDate(groupId, taskId, due);
    const task = await getTask(groupId, taskId);
    assert(task !== null, "task disappeared");
    assert(task.status === "in_progress", `status is ${task.status}`);
    assert(task.dueDate?.toMillis() === due.getTime(), "dueDate was not saved");
    assert(
      task.createdAt !== null && task.updatedAt !== null && task.updatedAt.toMillis() >= task.createdAt.toMillis(),
      "updatedAt was not refreshed",
    );
    await setTaskDueDate(groupId, taskId, null);
    assert((await getTask(groupId, taskId))?.dueDate === null, "dueDate was not cleared");
    return "status, deadline and cleared deadline saved";
  });

  await check("updateTask rejects an empty change set", () =>
    expectDatabaseError("invalid-argument", () => updateTask(groupId, taskId, {})),
  );

  await check('Pending server timestamps read as estimates', async () => {
    const ref = taskDoc(groupId, taskId);
    const pending = updateDoc(ref, { updatedAt: serverTimestamp() });
    const cached = await getDocFromCache(ref);
    await pending;
    if (!cached.metadata.hasPendingWrites) {
      throw new SkipCheck("the write was acknowledged before the cache read, so no pending value was observed");
    }
    assert(cached.data()?.updatedAt === null, "default read did not return null for the pending timestamp");
    assert(parseTask(cached)?.updatedAt instanceof Timestamp, "parseTask did not return an estimate");
    return "default read gives null; parseTask gives a Timestamp";
  });

  let queryGroupId = "";
  await check("Task queries return the expected tasks in order", async () => {
    queryGroupId = await createGroup({ name: "Query checks", memberIds: [otherUid] });
    const now = Date.now();
    const days = (count: number) => new Date(now + count * DAY_MS);
    const ids: Record<string, string> = {};
    ids.ownerSoon = await createTask(queryGroupId, { title: "Owner soon", assigneeId: ownerUid, dueDate: days(2) });
    ids.unassignedUndated = await createTask(queryGroupId, { title: "Unassigned undated" });
    ids.otherOverdue = await createTask(queryGroupId, { title: "Other overdue", status: "in_progress", assigneeId: otherUid, dueDate: days(-3) });
    ids.ownerDonePast = await createTask(queryGroupId, { title: "Owner done past", status: "done", assigneeId: ownerUid, dueDate: days(-1) });
    ids.otherLater = await createTask(queryGroupId, { title: "Other later", assigneeId: otherUid, dueDate: days(10) });
    const idsOf = (list: { items: { id: string }[] }) => list.items.map((task) => task.id);

    sameIds(idsOf(await getGroupTasks(queryGroupId)),
      [ids.ownerSoon, ids.unassignedUndated, ids.otherOverdue, ids.ownerDonePast, ids.otherLater], "getGroupTasks");
    sameIds(idsOf(await getTasksByStatus(queryGroupId, "todo")),
      [ids.unassignedUndated, ids.ownerSoon, ids.otherLater], "getTasksByStatus(todo)");
    sameIds(idsOf(await getTasksByAssignee(queryGroupId, ownerUid)),
      [ids.ownerDonePast, ids.ownerSoon], "getTasksByAssignee(owner)");
    sameIds(idsOf(await getTasksByAssignee(queryGroupId, otherUid, "todo")),
      [ids.otherLater], "getTasksByAssignee(other, todo)");
    sameIds(idsOf(await getTasksByAssignee(queryGroupId, UNASSIGNED)),
      [ids.unassignedUndated], "getTasksByAssignee(UNASSIGNED)");
    sameIds(idsOf(await getTasksDueBetween(queryGroupId, days(-5), days(5))),
      [ids.otherOverdue, ids.ownerDonePast, ids.ownerSoon], "getTasksDueBetween");
    sameIds(idsOf(await getOverdueTasks(queryGroupId, new Date(now))),
      [ids.otherOverdue], "getOverdueTasks");
    return "7 queries matched";
  });

  await check("Signed-in users can batch-read profiles (35 IDs, 2 queries)", async () => {
    const fakeIds = Array.from({ length: 33 }, (_, index) => `missing-user-${index}`);
    const { items, invalidIds } = await getUserProfiles([ownerUid, otherUid, ownerUid, ...fakeIds]);
    const found = items.map((profile) => profile.id).sort();
    sameIds(found, [ownerUid, otherUid].sort(), "profiles found");
    assert(invalidIds.length === 0, `invalid profiles: ${invalidIds.join(", ")}`);
    return "2 profiles found, 33 missing IDs ignored";
  });

  await check("The owner cannot be removed", () =>
    expectDatabaseError("invalid-argument", () => removeGroupMember(groupId, ownerUid)),
  );

  await check("Non-owners cannot rename a group", async () => {
    await signInAs(OTHER);
    try {
      return await expectDatabaseError("permission-denied", () => renameGroup(queryGroupId, "Renamed"));
    } finally {
      await signInAs(OWNER);
    }
  });

  await check("Removed members lose access to tasks", async () => {
    await removeGroupMember(groupId, otherUid);
    await signInAs(OTHER);
    try {
      return await expectDatabaseError("permission-denied", () => getGroupTasks(groupId));
    } finally {
      await signInAs(OWNER);
    }
  });

  await check("deleteTask removes the task", async () => {
    await deleteTask(groupId, taskId);
    assert((await getTask(groupId, taskId)) === null, "task still exists");
    return "task deleted";
  });

  for (const id of [groupId, queryGroupId]) {
    if (id === "") continue;
    const { items } = await getGroupTasks(id);
    await Promise.all(items.map((task) => deleteDoc(taskDoc(id, task.id))));
    await deleteDoc(groupDoc(id));
  }
  await signOut(auth);
  log("Cleaned up check groups and tasks.");
  return results;
}
