import { Timestamp } from "firebase/firestore";
import {
  GROUP_NAME_MAX_LENGTH,
  TASK_STATUSES,
  TITLE_MAX_LENGTH,
  UNASSIGNED,
} from "../../constants/firestore";
import type { TaskStatus } from "../../types/firestore";
import { DatabaseError } from "./errors";

/**
 * Input checks run before every write. firestore.rules only checks the task title, status
 * and field names, so the remaining checks here are the only enforcement for those fields.
 */

function invalid(message: string): DatabaseError {
  return new DatabaseError("invalid-argument", message);
}

export function requireId(value: string, label: string): string {
  if (typeof value !== "string" || value.trim() === "" || value.includes("/")) {
    throw invalid(`${label} must be a non-empty ID without "/".`);
  }
  return value;
}

/** Counts Unicode code points, so an emoji counts as one character rather than two. */
export function characterCount(value: string): number {
  return Array.from(value).length;
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value);
}

/** Returns the trimmed title. */
export function validateTitle(title: string): string {
  if (typeof title !== "string") throw invalid("Task title must be a string.");
  const trimmed = title.trim();
  if (trimmed === "") throw invalid("Task title is required.");
  if (characterCount(trimmed) > TITLE_MAX_LENGTH) {
    throw invalid(`Task title must be at most ${TITLE_MAX_LENGTH} characters.`);
  }
  return trimmed;
}

export function validateDescription(description: string): string {
  if (typeof description !== "string") throw invalid("Task description must be a string.");
  return description;
}

export function validateStatus(status: TaskStatus): TaskStatus {
  if (!isTaskStatus(status)) {
    throw invalid(`Task status must be one of: ${TASK_STATUSES.join(", ")}.`);
  }
  return status;
}

/** Returns the trimmed group name. */
export function validateGroupName(name: string): string {
  if (typeof name !== "string") throw invalid("Group name must be a string.");
  const trimmed = name.trim();
  if (trimmed === "") throw invalid("Group name is required.");
  if (characterCount(trimmed) > GROUP_NAME_MAX_LENGTH) {
    throw invalid(`Group name must be at most ${GROUP_NAME_MAX_LENGTH} characters.`);
  }
  return trimmed;
}

/** Converts a deadline to a Firestore Timestamp. `null` means no deadline. */
export function toDueDate(value: Date | null): Timestamp | null {
  if (value === null) return null;
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw invalid("Due date must be a valid Date or null.");
  }
  return Timestamp.fromDate(value);
}

/** An assignee must be UNASSIGNED or a current member of the group. */
export function validateAssignee(assigneeId: string, memberIds: readonly string[]): string {
  if (assigneeId === UNASSIGNED) return UNASSIGNED;
  requireId(assigneeId, "assigneeId");
  if (!memberIds.includes(assigneeId)) {
    throw invalid("The assignee must be a member of the group.");
  }
  return assigneeId;
}

/** Removes duplicates while keeping the first occurrence first. */
export function uniqueIds(ids: readonly string[], label: string): string[] {
  return [...new Set(ids.map((id) => requireId(id, label)))];
}
