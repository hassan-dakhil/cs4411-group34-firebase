import { useEffect, useState } from 'react'
import { UNASSIGNED } from '../../constants/firestore'
import {
  assignTask,
  createTask,
  deleteTask,
  getGroupTasks,
  getUserProfiles,
  setTaskDueDate,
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
import { ErrorState } from '../common/ErrorState'
import { LoadingState } from '../common/LoadingState'
import { Board } from './Board'
import { formatDateForInput, TaskForm } from '../tasks/TaskForm'
import type { TaskFormValues } from '../tasks/TaskForm'
import type { TaskCardPendingAction } from '../tasks/TaskCard'
import { subscribeToGroupTasks } from '../../services/taskBoardAdapter'

interface GroupTaskBoardProps {
  group: GroupRecord
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export function GroupTaskBoard({ group }: GroupTaskBoardProps) {
  const [tasks, setTasks] = useState<TaskRecord[]>([])
  const [members, setMembers] = useState<UserProfileRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [taskError, setTaskError] = useState('')
  const [writeError, setWriteError] = useState('')
  const [memberError, setMemberError] = useState('')
  const [invalidTaskIds, setInvalidTaskIds] = useState<string[]>([])
  const [isCreating, setIsCreating] = useState(false)
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null)
  const [pendingActions, setPendingActions] = useState<
    Record<string, TaskCardPendingAction>
  >({})

  function setPendingAction(
    taskId: string,
    action: TaskCardPendingAction | null,
  ) {
    setPendingActions((current) => {
      const next = { ...current }
      if (action) next[taskId] = action
      else delete next[taskId]
      return next
    })
  }

  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | undefined

    async function loadTasksAndSubscribe() {
      try {
        const result = await getGroupTasks(group.id)
        if (!active) return
        setTasks(result.items)
        setInvalidTaskIds(result.invalidIds)
        if (result.invalidIds.length > 0) {
          setTaskError(
            `Some task documents have invalid data and were skipped: ${result.invalidIds.join(', ')}`,
          )
        }
        setIsLoading(false)

        unsubscribe = subscribeToGroupTasks(
          group.id,
          (snapshotResult) => {
            if (!active) return
            setTasks(snapshotResult.items)
            setInvalidTaskIds(snapshotResult.invalidIds)
            setTaskError(
              snapshotResult.invalidIds.length > 0
                ? `Some task documents have invalid data and were skipped: ${snapshotResult.invalidIds.join(', ')}`
                : '',
            )
          },
          (error) => {
            if (!active) return
            setTaskError(`Could not sync tasks: ${getErrorMessage(error)}`)
          },
        )
      } catch (error) {
        if (active) {
          setTaskError(`Could not load tasks: ${getErrorMessage(error)}`)
          setIsLoading(false)
        }
      }
    }

    void loadTasksAndSubscribe()

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [group.id])

  useEffect(() => {
    let active = true

    getUserProfiles(group.memberIds)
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
  }, [group.id, group.memberIds])

  async function handleSaveTask(values: TaskFormValues) {
    setWriteError('')
    const taskBeingEdited = editingTask
    if (taskBeingEdited) setPendingAction(taskBeingEdited.id, 'save')

    try {
      if (!taskBeingEdited) {
        const input: NewTaskInput = {
          title: values.title,
          description: values.description,
          status: values.status,
          assigneeId: values.assigneeId,
          dueDate: values.dueDate,
        }
        await createTask(group.id, input)
        setIsCreating(false)
        return
      }

      const changes: TaskChanges = {}
      if (values.title !== taskBeingEdited.title) changes.title = values.title
      if (values.description !== taskBeingEdited.description) {
        changes.description = values.description
      }
      if (Object.keys(changes).length > 0) {
        await updateTask(group.id, taskBeingEdited.id, changes)
      }
      if (values.status !== taskBeingEdited.status) {
        await setTaskStatus(group.id, taskBeingEdited.id, values.status)
      }
      if (values.assigneeId !== taskBeingEdited.assigneeId) {
        await assignTask(
          group.id,
          taskBeingEdited.id,
          values.assigneeId || UNASSIGNED,
        )
      }
      if (
        formatDateForInput(values.dueDate ?? null) !==
        formatDateForInput(taskBeingEdited.dueDate?.toDate())
      ) {
        await setTaskDueDate(group.id, taskBeingEdited.id, values.dueDate ?? null)
      }
      setEditingTask(null)
    } catch (error) {
      setWriteError(`Could not save task: ${getErrorMessage(error)}`)
      throw error
    } finally {
      if (taskBeingEdited) setPendingAction(taskBeingEdited.id, null)
    }
  }

  async function handleDeleteTask(task: TaskRecord) {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return
    setWriteError('')
    setPendingAction(task.id, 'delete')
    try {
      await deleteTask(group.id, task.id)
    } catch (error) {
      setWriteError(`Could not delete task: ${getErrorMessage(error)}`)
    } finally {
      setPendingAction(task.id, null)
    }
  }

  async function handleStatusChange(task: TaskRecord, status: TaskStatus) {
    setWriteError('')
    setPendingAction(task.id, 'status')
    try {
      await setTaskStatus(group.id, task.id, status)
    } catch (error) {
      setWriteError(`Could not update task status: ${getErrorMessage(error)}`)
    } finally {
      setPendingAction(task.id, null)
    }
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

      {taskError && (
        <ErrorState
          title="Task data issue"
          message={taskError}
        />
      )}
      {writeError && (
        <ErrorState title="Task write failed" message={writeError} />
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
        onDelete={(task) => void handleDeleteTask(task)}
        onStatusChange={(task, status) =>
          void handleStatusChange(task, status)
        }
      />
    </section>
  )
}
