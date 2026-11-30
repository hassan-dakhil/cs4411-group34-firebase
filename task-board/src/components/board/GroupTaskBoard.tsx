import { useEffect, useMemo, useState } from 'react'
import { TASK_STATUS_LABELS, UNASSIGNED } from '../../constants/firestore'
import {
  createTask,
  deleteTask,
  getUserProfiles,
  setTaskStatus,
  updateTask,
} from '../../services/db'
import type {
  GroupRecord,
  NewTaskInput,
  TaskChanges,
  TaskRecord,
  TaskStatus,
  UserProfileRecord,
} from '../../types/firestore'
import { useGroupTasks } from '../../hooks/useGroupTasks'
import { trackWrite } from '../../services/realtime/writeTracker'
import { ErrorState } from '../common/ErrorState'
import { LoadingState } from '../common/LoadingState'
import { OnlineMembers } from '../sync/OnlineMembers'
import { SyncStatusBanner } from '../sync/SyncStatusBanner'
import { Board } from './Board'
import { TaskForm } from '../tasks/TaskForm'
import { formatDateForInput } from '../../utils/date'
import type { TaskFormValues } from '../tasks/TaskForm'
import type { TaskCardPendingAction } from '../tasks/TaskCard'

interface GroupTaskBoardProps {
  group: GroupRecord
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export function GroupTaskBoard({ group }: GroupTaskBoardProps) {
  const tasksResult = useGroupTasks(group.id)
  const tasks = tasksResult.data
  const invalidTaskIds = tasksResult.invalidIds
  const isLoading = tasksResult.status === 'loading'
  const taskError = tasksResult.error
    ? `Could not sync tasks: ${getErrorMessage(tasksResult.error)}`
    : invalidTaskIds.length > 0
      ? `Some task documents have invalid data and were skipped: ${invalidTaskIds.join(', ')}`
      : ''
  const [members, setMembers] = useState<UserProfileRecord[]>([])
  const [memberError, setMemberError] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null)

  // Writes do not block the UI: offline they are applied to the local cache at once and the
  // server acknowledges them on reconnection. Tasks waiting for acknowledgement get a badge.
  const pendingActions = useMemo(() => {
    const actions: Record<string, TaskCardPendingAction> = {}
    for (const taskId of tasksResult.pendingIds) actions[taskId] = 'sync'
    return actions
  }, [tasksResult.pendingIds])

  // The group arrives from a live subscription, so memberIds is a new array on every snapshot;
  // depend on its contents to fetch profiles only when membership actually changes.
  const memberKey = group.memberIds.join(',')

  useEffect(() => {
    let active = true

    getUserProfiles(memberKey === '' ? [] : memberKey.split(','))
      .then(({ items }) => {
        if (active) setMembers(items)
      })
      .catch((error: unknown) => {
        if (active) {
          setMemberError(`Could not load group members: ${getErrorMessage(error)}`)
        }
      })

    return () => {
      active = false
    }
  }, [memberKey])

  // Rejections (including ones that arrive after reconnecting) are reported by trackWrite.
  async function handleSaveTask(values: TaskFormValues) {
    const taskBeingEdited = editingTask

    if (!taskBeingEdited) {
      const input: NewTaskInput = {
        title: values.title,
        description: values.description,
        status: values.status,
        assigneeId: values.assigneeId,
        dueDate: values.dueDate,
      }
      trackWrite(`Creating "${values.title}"`, createTask(group.id, input))
      setIsCreating(false)
      return
    }

    // Only fields the user changed are sent, in one field-level update, so concurrent edits
    // to other fields of the same task are preserved.
    const changes: TaskChanges = {}
    if (values.title !== taskBeingEdited.title) changes.title = values.title
    if (values.description !== taskBeingEdited.description) {
      changes.description = values.description
    }
    if (values.status !== taskBeingEdited.status) changes.status = values.status
    if (values.assigneeId !== taskBeingEdited.assigneeId) {
      changes.assigneeId = values.assigneeId || UNASSIGNED
    }
    if (
      formatDateForInput(values.dueDate ?? null) !==
      formatDateForInput(taskBeingEdited.dueDate?.toDate())
    ) {
      changes.dueDate = values.dueDate ?? null
    }
    if (Object.keys(changes).length > 0) {
      trackWrite(
        `Saving "${values.title}"`,
        updateTask(group.id, taskBeingEdited.id, changes),
      )
    }
    setEditingTask(null)
  }

  function handleDeleteTask(task: TaskRecord) {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return
    trackWrite(`Deleting "${task.title}"`, deleteTask(group.id, task.id))
  }

  function handleStatusChange(task: TaskRecord, status: TaskStatus) {
    trackWrite(
      `Moving "${task.title}" to ${TASK_STATUS_LABELS[status]}`,
      setTaskStatus(group.id, task.id, status),
    )
  }

  if (isLoading) return <LoadingState message="Loading tasks…" />

  return (
    <section className="group-task-board">
      <div className="group-task-board-toolbar">
        <div>
          <h2>Task board</h2>
          <p>Tasks in {group.name}</p>
        </div>
        {!isCreating && !editingTask && (
          <button
            className="button button-primary"
            type="button"
            onClick={() => setIsCreating(true)}
          >
            Create task
          </button>
        )}
      </div>

      <SyncStatusBanner
        sync={tasksResult.sync}
        pendingCount={tasksResult.pendingIds.size}
      />
      <OnlineMembers members={members} />

      {taskError && (
        <ErrorState
          title="Task data issue"
          message={taskError}
        />
      )}
      {memberError && <ErrorState title="Member data issue" message={memberError} />}
      {invalidTaskIds.length > 0 && (
        <p className="invalid-record-count" role="status">
          {invalidTaskIds.length} invalid task record(s) were omitted from the board.
        </p>
      )}

      {(isCreating || editingTask) && (
        <section className="panel task-editor-panel">
          <TaskForm
            key={editingTask?.id ?? 'new-task'}
            task={editingTask ?? undefined}
            members={members}
            onSave={handleSaveTask}
            onCancel={() => {
              setIsCreating(false)
              setEditingTask(null)
            }}
          />
        </section>
      )}

      <Board
        tasks={tasks}
        members={members}
        pendingActions={pendingActions}
        onEdit={(task) => {
          setIsCreating(false)
          setEditingTask(task)
        }}
        onDelete={handleDeleteTask}
        onStatusChange={handleStatusChange}
      />
    </section>
  )
}
