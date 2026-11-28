import type { TaskStatus } from "../types/firestore";

/** Collection names fixed by docs/architecture/firebase-schema.md. */
export const COLLECTIONS = {
  users: "users",
  groups: "groups",
  tasks: "tasks",
} as const;

/** Status values exactly as stored and as accepted by firestore.rules. */
export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress", "done"];

/** Display labels only. Never write these to Firestore; the rules reject them. */
export const TASK_STATUS_LABELS: Readonly<Record<TaskStatus, string>> = {
  todo: "To Do",
  in_progress: "In Progress",
  done: "Done",
};

/** Stored `assigneeId` for a task nobody is assigned to. */
export const UNASSIGNED = "";

/** Same limit as the `title.size() <= 200` check in firestore.rules. */
export const TITLE_MAX_LENGTH = 200;

/** Client-side limit only; firestore.rules does not restrict group names. */
export const GROUP_NAME_MAX_LENGTH = 100;

/** Firestore allows at most 30 values in an `in` filter. */
export const IN_QUERY_LIMIT = 30;
