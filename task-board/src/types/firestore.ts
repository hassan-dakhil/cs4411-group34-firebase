import type { Timestamp } from "firebase/firestore";

/**
 * Shared Firestore data models. These mirror docs/architecture/firebase-schema.md
 * and firestore.rules exactly; do not add, rename or retype fields without group agreement.
 *
 * Timestamp fields are `null` only when the stored document lacks the field. Pending
 * `serverTimestamp()` writes are read as local estimates (see SNAPSHOT_OPTIONS).
 */

/** Status values as stored. Use TASK_STATUS_LABELS for display text. */
export type TaskStatus = "todo" | "in_progress" | "done";

/** `users/{userId}`; the document ID is the Firebase Authentication UID. */
export interface UserProfile {
  displayName: string;
  email: string;
  photoURL: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/** `groups/{groupId}`. Shown as a "project" in the UI. */
export interface Group {
  name: string;
  ownerId: string;
  /** Auth UIDs of every member, always including the owner. */
  memberIds: string[];
  createdAt: Timestamp | null;
}

/** `groups/{groupId}/tasks/{taskId}`. These eight fields are the only ones the rules accept. */
export interface Task {
  title: string;
  description: string;
  status: TaskStatus;
  /** Auth UID of the assignee, or UNASSIGNED (`""`). */
  assigneeId: string;
  /** `null` means the task has no deadline. */
  dueDate: Timestamp | null;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserProfileRecord extends UserProfile {
  id: string;
}

export interface GroupRecord extends Group {
  id: string;
}

export interface TaskRecord extends Task {
  id: string;
  /** ID of the parent group, taken from the document path rather than stored in the task. */
  groupId: string;
}

/** Input for createGroup. The owner is always the signed-in user. */
export interface NewGroupInput {
  name: string;
  /** Additional members. The owner is added automatically. */
  memberIds?: string[];
}

/** Input for createTask. `createdBy` is always the signed-in user. */
export interface NewTaskInput {
  title: string;
  description?: string;
  /** Defaults to `"todo"`. */
  status?: TaskStatus;
  /** Defaults to UNASSIGNED. */
  assigneeId?: string;
  /** Defaults to `null` (no deadline). */
  dueDate?: Date | null;
}

/** Fields that updateTask may change. Omitted fields are left unchanged. */
export interface TaskChanges {
  title?: string;
  description?: string;
  status?: TaskStatus;
  assigneeId?: string;
  dueDate?: Date | null;
}

/** Result of reading many documents. Documents that fail schema validation are skipped and listed. */
export interface ParsedList<T> {
  items: T[];
  invalidIds: string[];
}
