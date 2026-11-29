import {
  arrayRemove,
  arrayUnion,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import type { FieldValue, Query, QuerySnapshot, WriteBatch } from "firebase/firestore";
import { db } from "../../firebase";
import { UNASSIGNED } from "../../constants/firestore";
import type { Group, GroupRecord, NewGroupInput, ParsedList } from "../../types/firestore";
import { DatabaseError, attempt } from "./errors";
import { parseGroup, parseGroupQuerySnapshot } from "./parsers";
import { groupDoc, groupsCollection, tasksCollection } from "./paths";
import { requireCurrentUid } from "./session";
import { requireUserProfiles } from "./userService";
import { requireId, uniqueIds, validateGroupName } from "./validation";

/**
 * Operations on `groups/{groupId}`. Write promises resolve when the server acknowledges the
 * write. While offline the change is applied to the local cache straight away (listeners see
 * it), but the promise stays pending until the client reconnects, so the UI should not block
 * on it.
 *
 * deleteGroup is deferred: Firestore does not delete subcollections automatically, and
 * deleting a group's tasks from the client first is not reliable.
 */

type GroupCreatePayload = Omit<Group, "createdAt"> & { createdAt: FieldValue };

/**
 * Creates a group owned by the signed-in user and returns its ID. The owner is always a
 * member. Every other member must already have a user profile.
 */
export async function createGroup(input: NewGroupInput): Promise<string> {
  const ownerId = requireCurrentUid();
  const name = validateGroupName(input.name);
  const memberIds = uniqueIds([ownerId, ...(input.memberIds ?? [])], "memberId");
  await requireUserProfiles(memberIds.filter((id) => id !== ownerId));

  const ref = doc(groupsCollection());
  const payload: GroupCreatePayload = { name, ownerId, memberIds, createdAt: serverTimestamp() };
  await attempt("Creating group", () => setDoc(ref, payload));
  return ref.id;
}

/**
 * Throws permission-denied if the signed-in user is not a member. The rules read
 * `resource.data.memberIds`, so a group that does not exist is also reported as
 * permission-denied rather than null.
 */
export async function getGroup(groupId: string): Promise<GroupRecord | null> {
  requireCurrentUid();
  const snapshot = await attempt("Reading group", () => getDoc(groupDoc(groupId)));
  if (!snapshot.exists()) return null;
  const group = parseGroup(snapshot);
  if (!group) {
    throw new DatabaseError("invalid-data", `Group ${groupId} does not match the schema.`);
  }
  return group;
}

export async function requireGroup(groupId: string): Promise<GroupRecord> {
  const group = await getGroup(groupId);
  if (!group) throw new DatabaseError("not-found", `Group ${groupId} does not exist.`);
  return group;
}

/** The rules also enforce this; checking first gives the caller a clearer error. */
async function requireOwnedGroup(groupId: string): Promise<GroupRecord> {
  const uid = requireCurrentUid();
  const group = await requireGroup(groupId);
  if (group.ownerId !== uid) {
    throw new DatabaseError("permission-denied", "Only the group owner can change the group.");
  }
  return group;
}

/**
 * Groups the signed-in user belongs to, newest first. The `memberIds` filter is required:
 * the rules reject any groups query that could return a group the user is not in.
 * Index: groups (memberIds CONTAINS, createdAt DESC).
 */
export function buildMyGroupsQuery(): Query {
  const uid = requireCurrentUid();
  return query(
    groupsCollection(),
    where("memberIds", "array-contains", uid),
    orderBy("createdAt", "desc"),
  );
}

export async function getMyGroups(): Promise<ParsedList<GroupRecord>> {
  const groupsQuery = buildMyGroupsQuery();
  const snapshot = await attempt("Listing groups", () => getDocs(groupsQuery));
  return parseGroupQuerySnapshot(snapshot);
}

export async function renameGroup(groupId: string, name: string): Promise<void> {
  const validName = validateGroupName(name);
  await requireOwnedGroup(groupId);
  await attempt("Renaming group", () => updateDoc(groupDoc(groupId), { name: validName }));
}

/** Owner only, under the current rules. The new member must have a user profile. */
export async function addGroupMember(groupId: string, memberId: string): Promise<void> {
  requireId(memberId, "memberId");
  await requireOwnedGroup(groupId);
  await requireUserProfiles([memberId]);
  await attempt("Adding group member", () =>
    updateDoc(groupDoc(groupId), { memberIds: arrayUnion(memberId) }),
  );
}

/** A batch holds at most 500 writes: the group update plus one per unassigned task. */
export const MAX_TASKS_UNASSIGNED_ON_REMOVAL = 499;

function assignedTasksQuery(groupId: string, memberId: string): Query {
  return query(tasksCollection(groupId), where("assigneeId", "==", memberId));
}

function unassignAll(batch: WriteBatch, tasks: QuerySnapshot): void {
  for (const task of tasks.docs) {
    batch.update(task.ref, { assigneeId: UNASSIGNED, updatedAt: serverTimestamp() });
  }
}

/**
 * Removes `memberId` from the group and unassigns their tasks in one atomic batch: either
 * the member is removed and every task found is unassigned, or nothing changes. Only
 * `assigneeId` and `updatedAt` change; the tasks are kept.
 *
 * An assignment to the member committed between the query and the batch is not in the
 * batch. After the batch, the rules reject new assignments to a non-member, so when the
 * caller can still read the group's tasks (`sweepLateAssignments`), one more pass unassigns
 * any such task. That pass is a separate write: if it fails, the member is already removed
 * and the error is reported.
 */
export async function unassignTasksAndRemoveMember(
  groupId: string,
  memberId: string,
  sweepLateAssignments: boolean,
): Promise<void> {
  const action = "Removing group member";
  const assigned = await attempt(action, () => getDocs(assignedTasksQuery(groupId, memberId)));
  if (assigned.size > MAX_TASKS_UNASSIGNED_ON_REMOVAL) {
    throw new DatabaseError(
      "failed-precondition",
      `This member has ${assigned.size} assigned tasks; at most ${MAX_TASKS_UNASSIGNED_ON_REMOVAL} ` +
        "can be unassigned in one removal. Reassign some of their tasks first.",
    );
  }

  const batch = writeBatch(db);
  batch.update(groupDoc(groupId), { memberIds: arrayRemove(memberId) });
  unassignAll(batch, assigned);
  await attempt(action, () => batch.commit());

  if (!sweepLateAssignments) return;
  const late = await attempt(action, () => getDocs(assignedTasksQuery(groupId, memberId)));
  if (late.empty) return;
  const sweep = writeBatch(db);
  unassignAll(sweep, late);
  await attempt(action, () => sweep.commit());
}

/** Owner only. The owner cannot be removed. The member's tasks become unassigned. */
export async function removeGroupMember(groupId: string, memberId: string): Promise<void> {
  requireId(memberId, "memberId");
  const group = await requireOwnedGroup(groupId);
  if (memberId === group.ownerId) {
    throw new DatabaseError("invalid-argument", "The group owner cannot be removed.");
  }
  await unassignTasksAndRemoveMember(groupId, memberId, true);
}
