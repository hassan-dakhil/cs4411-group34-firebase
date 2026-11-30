/**
 * Public Firestore service layer. Import from "services/db" rather than individual files.
 */
export { DatabaseError } from "./errors";
export type { DatabaseErrorCode } from "./errors";

export {
  SNAPSHOT_OPTIONS,
  parseGroup,
  parseGroupQuerySnapshot,
  parseTask,
  parseTaskQuerySnapshot,
  parseUserProfile,
  parseUserQuerySnapshot,
} from "./parsers";

export {
  addGroupMember,
  buildMyGroupsQuery,
  createGroup,
  getGroup,
  getMyGroups,
  MAX_TASKS_UNASSIGNED_ON_REMOVAL,
  removeGroupMember,
  renameGroup,
  unassignTasksAndRemoveMember,
} from "./groupService";

export {
  assignTask,
  createTask,
  deleteTask,
  getTask,
  setTaskDueDate,
  setTaskStatus,
  updateTask,
} from "./taskService";

export {
  buildGroupTasksQuery,
  buildOverdueTasksQuery,
  buildTasksByAssigneeQuery,
  buildTasksByStatusQuery,
  buildTasksDueBetweenQuery,
  getGroupTasks,
  getOverdueTasks,
  getTasksByAssignee,
  getTasksByStatus,
  getTasksDueBetween,
} from "./taskQueries";

export { getUserProfile, getUserProfiles } from "./userService";
