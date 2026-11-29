import type { TaskRecord, TaskStatus } from '../../types/firestore'
import { TASK_STATUS_LABELS } from '../../constants/firestore'
import { PendingBadge } from '../sync/PendingBadge'

/** 'sync' means the task has local changes waiting for the server; the card stays editable. */
export type TaskCardPendingAction = 'save' | 'delete' | 'status' | 'sync'

interface TaskCardProps {
  task: TaskRecord
  assigneeName: string
  pendingAction: TaskCardPendingAction | null
  onEdit: (task: TaskRecord) => void
  onDelete: (task: TaskRecord) => void
  onStatusChange: (task: TaskRecord, status: TaskStatus) => void
}

const TASK_STATUS_ORDER: readonly TaskStatus[] = [
  'todo',
  'in_progress',
  'done',
]

export function TaskCard({
  task,
  assigneeName,
  pendingAction,
  onEdit,
  onDelete,
  onStatusChange,
}: TaskCardProps) {
  const statusIndex = TASK_STATUS_ORDER.indexOf(task.status)
  const previousStatus = TASK_STATUS_ORDER[statusIndex - 1]
  const nextStatus = TASK_STATUS_ORDER[statusIndex + 1]
  const isPending = pendingAction !== null && pendingAction !== 'sync'

  return (
    <article className="task-card">
      <div className="task-card-heading">
        <h3>{task.title}</h3>
        <span className={`task-status-badge status-${task.status}`}>
          {TASK_STATUS_LABELS[task.status]}
        </span>
      </div>
      {pendingAction === 'sync' && <PendingBadge />}
      {task.description && <p className="task-description">{task.description}</p>}
      <dl className="task-details">
        <div>
          <dt>Assignee</dt>
          <dd>{assigneeName}</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd>
            {task.dueDate
              ? task.dueDate.toDate().toLocaleDateString()
              : 'No deadline'}
          </dd>
        </div>
      </dl>
      <div className="task-card-actions">
        <button className="button button-secondary" type="button" onClick={() => onEdit(task)} disabled={isPending}>
          Edit
        </button>
        <button className="button button-danger" type="button" onClick={() => onDelete(task)} disabled={isPending}>
          {pendingAction === 'delete' ? 'Deleting…' : 'Delete'}
        </button>
      </div>
      <div className="task-move-actions">
        <button
          className="button button-tertiary"
          type="button"
          disabled={!previousStatus || isPending}
          onClick={() => {
            if (previousStatus) onStatusChange(task, previousStatus)
          }}
        >
          {pendingAction === 'status' ? 'Updating…' : 'Move back'}
        </button>
        <button
          className="button button-tertiary"
          type="button"
          disabled={!nextStatus || isPending}
          onClick={() => {
            if (nextStatus) onStatusChange(task, nextStatus)
          }}
        >
          Move forward
        </button>
      </div>
    </article>
  )
}
