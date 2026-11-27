import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import type { FieldValue } from "firebase/firestore";
import { UNASSIGNED } from "../../constants/firestore";
import type {
  NewTaskInput,
  Task,
  TaskChanges,
  TaskRecord,
  TaskStatus,
} from "../../types/firestore";
import { DatabaseError, attempt } from "./errors";
import { requireGroup } from "./groupService";
import { parseTask } from "./parsers";
import { taskDoc, tasksCollection } from "./paths";
import { requireCurrentUid } from "./session";
import {
  toDueDate,
  validateAssignee,
  validateDescription,
  validateStatus,
  validateTitle,
} from "./validation";

/**
 * Operations on `groups/{groupId}/tasks/{taskId}`. The payload types allow only the eight
 * schema fields, because firestore.rules rejects a task write with any other field.
 *
 * Updates are plain field-level writes rather than transactions, so they queue while
 * offline. Two clients changing different fields both keep their change; for the same field
 * the last write to reach the server wins.
 */

type TaskCreatePayload = Omit<Task, "createdAt" | "updatedAt"> & {
  createdAt: FieldValue;
  updatedAt: FieldValue;
};

type TaskUpdatePayload = Partial<
  Pick<Task, "title" | "description" | "status" | "assigneeId" | "dueDate">
> & { updatedAt: FieldValue };

/** Creates a task created by the signed-in user and returns its ID. Members only. */
export async function createTask(groupId: string, input: NewTaskInput): Promise<string> {
  const createdBy = requireCurrentUid();
  const title = validateTitle(input.title);
  const description = validateDescription(input.description ?? "");
  const status = validateStatus(input.status ?? "todo");
  const dueDate = toDueDate(input.dueDate ?? null);
  const group = await requireGroup(groupId);
  const assigneeId = validateAssignee(input.assigneeId ?? UNASSIGNED, group.memberIds);

  const ref = doc(tasksCollection(groupId));
  const payload: TaskCreatePayload = {
    title,
    description,
    status,
    assigneeId,
    dueDate,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await attempt("Creating task", () => setDoc(ref, payload));
  return ref.id;
}

/** Returns null when the task does not exist. */
export async function getTask(groupId: string, taskId: string): Promise<TaskRecord | null> {
  requireCurrentUid();
  const snapshot = await attempt("Reading task", () => getDoc(taskDoc(groupId, taskId)));
  if (!snapshot.exists()) return null;
  const task = parseTask(snapshot);
  if (!task) {
    throw new DatabaseError("invalid-data", `Task ${taskId} does not match the schema.`);
  }
  return task;
}

/** Changes only the given fields and always refreshes `updatedAt`. */
export async function updateTask(
  groupId: string,
  taskId: string,
  changes: TaskChanges,
): Promise<void> {
  requireCurrentUid();
  const ref = taskDoc(groupId, taskId);
  const payload: TaskUpdatePayload = { updatedAt: serverTimestamp() };
  if (changes.title !== undefined) payload.title = validateTitle(changes.title);
  if (changes.description !== undefined) {
    payload.description = validateDescription(changes.description);
  }
  if (changes.status !== undefined) payload.status = validateStatus(changes.status);
  if (changes.dueDate !== undefined) payload.dueDate = toDueDate(changes.dueDate);
  if (changes.assigneeId !== undefined) {
    payload.assigneeId =
      changes.assigneeId === UNASSIGNED
        ? UNASSIGNED
        : validateAssignee(changes.assigneeId, (await requireGroup(groupId)).memberIds);
  }
  if (Object.keys(payload).length === 1) {
    throw new DatabaseError("invalid-argument", "No task fields were given to update.");
  }
  await attempt("Updating task", () => updateDoc(ref, payload));
}

/** Pass UNASSIGNED to clear the assignee. */
export function assignTask(groupId: string, taskId: string, assigneeId: string): Promise<void> {
  return updateTask(groupId, taskId, { assigneeId });
}

export function setTaskStatus(groupId: string, taskId: string, status: TaskStatus): Promise<void> {
  return updateTask(groupId, taskId, { status });
}

/** Pass null to remove the deadline. */
export function setTaskDueDate(groupId: string, taskId: string, dueDate: Date | null): Promise<void> {
  return updateTask(groupId, taskId, { dueDate });
}

export async function deleteTask(groupId: string, taskId: string): Promise<void> {
  requireCurrentUid();
  await attempt("Deleting task", () => deleteDoc(taskDoc(groupId, taskId)));
}
