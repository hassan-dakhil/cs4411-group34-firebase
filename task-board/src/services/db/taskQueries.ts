import { Timestamp, getDocs, orderBy, query, where } from "firebase/firestore";
import type { Query } from "firebase/firestore";
import { UNASSIGNED } from "../../constants/firestore";
import type { ParsedList, TaskRecord, TaskStatus } from "../../types/firestore";
import { attempt } from "./errors";
import { parseTaskQuerySnapshot } from "./parsers";
import { tasksCollection } from "./paths";
import { requireCurrentUid } from "./session";
import { requireId, validateStatus } from "./validation";

/**
 * The supported task queries. Each builder returns a Firestore Query for real-time
 * listeners (Praveen's hooks call onSnapshot and parseTaskQuerySnapshot); each get* function
 * runs the same query once.
 *
 * Only these filter and sort combinations are supported, and each is covered by an index:
 *
 * | Query               | Filters                                | Order        | Index                          |
 * |---------------------|----------------------------------------|--------------|--------------------------------|
 * | Group tasks         | none                                   | createdAt ↑  | automatic single-field         |
 * | By status           | status ==                              | dueDate ↑    | status, dueDate                |
 * | By assignee         | assigneeId ==                          | dueDate ↑    | assigneeId, dueDate            |
 * | By assignee+status  | assigneeId ==, status ==               | dueDate ↑    | assigneeId, status, dueDate    |
 * | Due between         | dueDate >= start, dueDate < end        | dueDate ↑    | automatic single-field         |
 * | Overdue             | status in [todo, in_progress], dueDate < now | dueDate ↑ | status, dueDate            |
 *
 * Tasks with `dueDate: null` sort before dated tasks in the dueDate-ordered queries, and are
 * excluded from the date-range and overdue queries. Queries are per group: the rules only
 * allow task reads under `groups/{groupId}/tasks`, so there is no cross-group task query.
 */

/** All tasks in a group, oldest first. */
export function buildGroupTasksQuery(groupId: string): Query {
  return query(tasksCollection(groupId), orderBy("createdAt", "asc"));
}

/** Tasks with one status, earliest deadline first. */
export function buildTasksByStatusQuery(groupId: string, status: TaskStatus): Query {
  return query(
    tasksCollection(groupId),
    where("status", "==", validateStatus(status)),
    orderBy("dueDate", "asc"),
  );
}

/**
 * Tasks for one assignee, optionally with one status, earliest deadline first. Pass
 * UNASSIGNED to list unassigned tasks.
 */
export function buildTasksByAssigneeQuery(
  groupId: string,
  assigneeId: string,
  status?: TaskStatus,
): Query {
  const assignee = assigneeId === UNASSIGNED ? UNASSIGNED : requireId(assigneeId, "assigneeId");
  const assigneeFilter = where("assigneeId", "==", assignee);
  const constraints =
    status === undefined
      ? [assigneeFilter, orderBy("dueDate", "asc")]
      : [assigneeFilter, where("status", "==", validateStatus(status)), orderBy("dueDate", "asc")];
  return query(tasksCollection(groupId), ...constraints);
}

/** Tasks due in [start, end), earliest first. Tasks without a deadline are excluded. */
export function buildTasksDueBetweenQuery(groupId: string, start: Date, end: Date): Query {
  return query(
    tasksCollection(groupId),
    where("dueDate", ">=", Timestamp.fromDate(start)),
    where("dueDate", "<", Timestamp.fromDate(end)),
    orderBy("dueDate", "asc"),
  );
}

/** Unfinished tasks whose deadline is before `now`, most overdue first. */
export function buildOverdueTasksQuery(groupId: string, now: Date = new Date()): Query {
  const unfinished: TaskStatus[] = ["todo", "in_progress"];
  return query(
    tasksCollection(groupId),
    where("status", "in", unfinished),
    where("dueDate", "<", Timestamp.fromDate(now)),
    orderBy("dueDate", "asc"),
  );
}

async function runTaskQuery(action: string, buildQuery: () => Query): Promise<ParsedList<TaskRecord>> {
  requireCurrentUid();
  const taskQuery = buildQuery();
  const snapshot = await attempt(action, () => getDocs(taskQuery));
  return parseTaskQuerySnapshot(snapshot);
}

export function getGroupTasks(groupId: string): Promise<ParsedList<TaskRecord>> {
  return runTaskQuery("Listing tasks", () => buildGroupTasksQuery(groupId));
}

export function getTasksByStatus(groupId: string, status: TaskStatus): Promise<ParsedList<TaskRecord>> {
  return runTaskQuery("Listing tasks by status", () => buildTasksByStatusQuery(groupId, status));
}

export function getTasksByAssignee(
  groupId: string,
  assigneeId: string,
  status?: TaskStatus,
): Promise<ParsedList<TaskRecord>> {
  return runTaskQuery("Listing tasks by assignee", () =>
    buildTasksByAssigneeQuery(groupId, assigneeId, status),
  );
}

export function getTasksDueBetween(groupId: string, start: Date, end: Date): Promise<ParsedList<TaskRecord>> {
  return runTaskQuery("Listing tasks by deadline", () =>
    buildTasksDueBetweenQuery(groupId, start, end),
  );
}

export function getOverdueTasks(groupId: string, now: Date = new Date()): Promise<ParsedList<TaskRecord>> {
  return runTaskQuery("Listing overdue tasks", () => buildOverdueTasksQuery(groupId, now));
}
