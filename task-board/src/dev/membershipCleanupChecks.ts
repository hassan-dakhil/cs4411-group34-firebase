import { arrayRemove, doc, getDocFromServer, getDocs, query, serverTimestamp, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { UNASSIGNED } from "../constants/firestore";
import {
  MAX_TASKS_UNASSIGNED_ON_REMOVAL,
  assignTask,
  createGroup,
  createTask,
  deleteTask,
  parseTask,
  removeGroupMember,
} from "../services/db";
import { groupDoc, taskDoc, tasksCollection } from "../services/db/paths";
import { leaveGroup } from "../services/membership";
import type { TaskRecord } from "../types/firestore";
import { signInAs, writeSyntheticProfile } from "./emulatorAccounts";
import type { SyntheticAccount } from "./emulatorAccounts";
import { adminDeleteDocument, adminSetDocument, adminUpdateDocument } from "./emulatorRest";
import { openSecondClient } from "./secondClient";
import type { Logger } from "./seedRunner";

/**
 * DEVELOPMENT ONLY. Checks that removing a member (removeGroupMember) or leaving a group
 * (leaveGroup) unassigns the member's tasks, atomically and within the rules. Run from
 * runSyncChecks against the emulators.
 */

type Check = (name: string, run: () => Promise<string>) => Promise<void>;

const OWNER: SyntheticAccount = { key: "sync-owner", displayName: "Sync Owner", email: "sync-owner@example.test" };
const MEMBER: SyntheticAccount = { key: "sync-member", displayName: "Sync Member", email: "sync-member@example.test" };
const MEMBER_2: SyntheticAccount = { key: "sync-member-2", displayName: "Sync Member Two", email: "sync-member-2@example.test" };
const RACE_TRIALS = [0, 2, 5, 10, 20, 40];

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function errorCode(operation: Promise<unknown>): Promise<string> {
  try {
    await operation;
    return "succeeded";
  } catch (error) {
    return error instanceof Error && "code" in error ? String(error.code) : String(error);
  }
}

async function serverTask(groupId: string, taskId: string): Promise<TaskRecord> {
  const task = parseTask(await getDocFromServer(taskDoc(groupId, taskId)));
  assert(task !== null, `task ${taskId} is missing or invalid on the server`);
  return task;
}

async function members(groupId: string): Promise<string[]> {
  const memberIds: unknown = (await getDocFromServer(groupDoc(groupId))).get("memberIds");
  return Array.isArray(memberIds) ? memberIds.map(String) : [];
}

async function assignedCount(groupId: string, uid: string): Promise<number> {
  return (await getDocs(query(tasksCollection(groupId), where("assigneeId", "==", uid)))).size;
}

const millis = (value: { toMillis(): number } | null) => value?.toMillis() ?? null;

/** Creates `count` tasks assigned to `assigneeId` in batches of at most 250. */
async function createAssignedTasks(groupId: string, ownerUid: string, assigneeId: string, count: number): Promise<void> {
  for (let start = 0; start < count; start += 250) {
    const batch = writeBatch(db);
    for (let index = start; index < Math.min(count, start + 250); index += 1) {
      batch.set(doc(tasksCollection(groupId)), {
        title: `Bulk task ${index + 1}`,
        description: "",
        status: "todo",
        assigneeId,
        dueDate: null,
        createdBy: ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export async function runMembershipCleanupChecks(check: Check, log: Logger, ownerUid: string, memberUid: string): Promise<void> {
  const member2Uid = await signInAs(MEMBER_2);
  await writeSyntheticProfile(member2Uid, MEMBER_2);
  await signInAs(OWNER);

  const allMembers = [ownerUid, memberUid, member2Uid];
  const groupId = await createGroup({ name: `Cleanup checks ${new Date().toISOString()}`, memberIds: [memberUid, member2Uid] });
  const restoreMembers = () => adminUpdateDocument(`groups/${groupId}`, { memberIds: allMembers });
  const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const assigned = [
    await createTask(groupId, { title: "Member task 1", description: "In progress", status: "in_progress", assigneeId: memberUid, dueDate: due }),
    await createTask(groupId, { title: "Member task 2", description: "Finished", status: "done", assigneeId: memberUid }),
    await createTask(groupId, { title: "Member task 3", assigneeId: memberUid }),
  ];
  const ownerTask = await createTask(groupId, { title: "Owner task", assigneeId: ownerUid });
  const openTask = await createTask(groupId, { title: "Unassigned task" });
  log(`Cleanup group ${groupId}.`);

  await check("Removing a member unassigns their tasks and keeps every other field", async () => {
    const before = new Map<string, TaskRecord>();
    for (const id of [...assigned, ownerTask, openTask]) before.set(id, await serverTask(groupId, id));
    await removeGroupMember(groupId, memberUid);
    const now = await members(groupId);
    assert(!now.includes(memberUid), "member is still in memberIds");
    assert(now.includes(ownerUid) && now.includes(member2Uid), `other members changed: ${JSON.stringify(now)}`);
    for (const id of assigned) {
      const old = before.get(id);
      const task = await serverTask(groupId, id);
      assert(old !== undefined, "missing before-state");
      assert(task.assigneeId === UNASSIGNED, `${task.title} is still assigned to ${task.assigneeId}`);
      assert(
        task.title === old.title && task.description === old.description && task.status === old.status &&
          millis(task.dueDate) === millis(old.dueDate) && task.createdBy === old.createdBy &&
          millis(task.createdAt) === millis(old.createdAt),
        `${task.title}: a field other than assigneeId/updatedAt changed`,
      );
      assert((millis(task.updatedAt) ?? 0) > (millis(old.updatedAt) ?? 0), `${task.title}: updatedAt did not advance`);
    }
    for (const id of [ownerTask, openTask]) {
      const task = await serverTask(groupId, id);
      const old = before.get(id);
      assert(task.assigneeId === old?.assigneeId && millis(task.updatedAt) === millis(old.updatedAt), `${task.title} was modified`);
    }
    assert((await assignedCount(groupId, memberUid)) === 0, "a task is still assigned to the removed member");
    return "member removed; 3 tasks (todo, in_progress, done) unassigned with updatedAt advanced; other tasks untouched";
  });

  await check("Removing a member who has no assigned tasks", async () => {
    await removeGroupMember(groupId, member2Uid);
    const now = await members(groupId);
    assert(!now.includes(member2Uid) && now.includes(ownerUid), `memberIds: ${JSON.stringify(now)}`);
    await restoreMembers();
    return "member removed; no task changes needed";
  });

  await check("Only the owner can remove members", async () => {
    await signInAs(MEMBER);
    try {
      const viaService = await errorCode(removeGroupMember(groupId, member2Uid));
      assert(viaService === "permission-denied", `removeGroupMember as a member: ${viaService}`);
      const direct = await errorCode(updateDoc(groupDoc(groupId), { memberIds: arrayRemove(member2Uid) }));
      assert(direct === "permission-denied", `direct update as a member: ${direct}`);
    } finally {
      await signInAs(OWNER);
    }
    const now = await members(groupId);
    assert(now.length === allMembers.length, `memberIds changed: ${JSON.stringify(now)}`);
    return "service and a direct write both denied; memberIds unchanged";
  });

  await check("The owner cannot remove themselves", async () => {
    const code = await errorCode(removeGroupMember(groupId, ownerUid));
    assert(code === "invalid-argument", `got ${code}`);
    assert((await members(groupId)).includes(ownerUid), "owner was removed");
    return "invalid-argument; owner still a member";
  });

  await check("A failed removal leaves the member and their tasks unchanged", async () => {
    await assignTask(groupId, assigned[0], memberUid);
    await assignTask(groupId, assigned[1], memberUid);
    const before = await Promise.all([serverTask(groupId, assigned[0]), serverTask(groupId, assigned[1])]);
    const brokenPath = `groups/${groupId}/tasks/broken-task`;
    await adminSetDocument(brokenPath, { title: "Task without the required fields", status: "todo", assigneeId: memberUid });
    try {
      const code = await errorCode(removeGroupMember(groupId, memberUid));
      assert(code === "permission-denied", `expected the rules to reject the batch, got ${code}`);
      assert((await members(groupId)).includes(memberUid), "member was removed even though the batch failed");
      for (const old of before) {
        const task = await serverTask(groupId, old.id);
        assert(task.assigneeId === memberUid && millis(task.updatedAt) === millis(old.updatedAt), `${task.title} was partially updated`);
      }
    } finally {
      await adminDeleteDocument(brokenPath);
    }
    await removeGroupMember(groupId, memberUid);
    await restoreMembers();
    return "one invalid task made the whole batch fail: member kept, valid tasks still assigned and unmodified";
  });

  await check(`Size limit: ${MAX_TASKS_UNASSIGNED_ON_REMOVAL} tasks succeed, ${MAX_TASKS_UNASSIGNED_ON_REMOVAL + 1} are refused with nothing written`, async () => {
    const bulkGroup = await createGroup({ name: `Cleanup size check ${new Date().toISOString()}`, memberIds: [memberUid] });
    const total = MAX_TASKS_UNASSIGNED_ON_REMOVAL + 1;
    await createAssignedTasks(bulkGroup, ownerUid, memberUid, total);
    const code = await errorCode(removeGroupMember(bulkGroup, memberUid));
    assert(code === "failed-precondition", `${total} tasks: got ${code}`);
    assert((await members(bulkGroup)).includes(memberUid), "member was removed despite the refusal");
    assert((await assignedCount(bulkGroup, memberUid)) === total, "tasks were changed despite the refusal");
    const one = (await getDocs(query(tasksCollection(bulkGroup), where("assigneeId", "==", memberUid)))).docs[0];
    await deleteTask(bulkGroup, one.id);
    const started = Date.now();
    await removeGroupMember(bulkGroup, memberUid);
    const elapsed = Date.now() - started;
    assert(!(await members(bulkGroup)).includes(memberUid), "member was not removed");
    assert((await assignedCount(bulkGroup, memberUid)) === 0, "some tasks are still assigned");
    assert((await assignedCount(bulkGroup, UNASSIGNED)) === MAX_TASKS_UNASSIGNED_ON_REMOVAL, "unexpected number of unassigned tasks");
    return `${total} refused (failed-precondition, nothing written); ${MAX_TASKS_UNASSIGNED_ON_REMOVAL} unassigned in one batch in ${elapsed} ms`;
  });

  await check("Leaving a group unassigns the leaver's tasks", async () => {
    await assignTask(groupId, assigned[2], memberUid);
    await signInAs(MEMBER);
    try {
      await leaveGroup(groupId);
    } finally {
      await signInAs(OWNER);
    }
    assert(!(await members(groupId)).includes(memberUid), "member is still in memberIds");
    const task = await serverTask(groupId, assigned[2]);
    assert(task.assigneeId === UNASSIGNED, `task is assigned to ${task.assigneeId}`);
    await restoreMembers();
    return "leaver removed and their task unassigned in one batch";
  });

  await check("Assigning a task to a member while they are being removed never leaves it assigned to them", async () => {
    const second = await openSecondClient(MEMBER_2);
    const outcomes: string[] = [];
    try {
      for (const wait of RACE_TRIALS) {
        await restoreMembers();
        await assignTask(groupId, openTask, UNASSIGNED);
        const assign = delay(wait).then(() =>
          updateDoc(doc(second.db, "groups", groupId, "tasks", openTask), { assigneeId: memberUid, updatedAt: serverTimestamp() }),
        );
        const [removal, assignment] = await Promise.allSettled([removeGroupMember(groupId, memberUid), assign]);
        assert(removal.status === "fulfilled", `removal failed: ${removal.status === "rejected" ? String(removal.reason) : ""}`);
        const task = await serverTask(groupId, openTask);
        assert(task.assigneeId !== memberUid, `trial +${wait} ms: task left assigned to the removed member`);
        assert((await assignedCount(groupId, memberUid)) === 0, `trial +${wait} ms: tasks still assigned to the removed member`);
        outcomes.push(`+${wait}ms assignment ${assignment.status === "fulfilled" ? "accepted, then unassigned" : "rejected"}`);
      }
    } finally {
      await second.close();
      await restoreMembers();
    }
    log(`  Race outcomes: ${outcomes.join("; ")}.`);
    return `${RACE_TRIALS.length} trials, task never left assigned to the removed member`;
  });
}
