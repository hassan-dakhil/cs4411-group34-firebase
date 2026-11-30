import { EmptyState } from '../common/EmptyState'
import { TaskCard } from '../tasks/TaskCard'
import type { TaskRecord, TaskStatus } from '../../types/firestore'
import type { TaskCardPendingAction } from '../tasks/TaskCard'

interface BoardColumnProps {
  status: TaskStatus
  label: string
  tasks: TaskRecord[]
  assigneeNames: ReadonlyMap<string, string>
  pendingActions: Readonly<Record<string, TaskCardPendingAction>>
  onEdit: (task: TaskRecord) => void
  onDelete: (task: TaskRecord) => void
  onStatusChange: (task: TaskRecord, status: TaskStatus) => void
}

export function BoardColumn({
  status,
  label,
  tasks,
  assigneeNames,
  pendingActions,
  onEdit,
  onDelete,
  onStatusChange,
}: BoardColumnProps) {
  return (
    <section className={`board-column column-${status}`} aria-labelledby={`column-${status}`}>
      <header className="board-column-heading">
        <h2 id={`column-${status}`}>{label}</h2>
        <span className="task-count" aria-label={`${tasks.length} tasks`}>
          {tasks.length}
        </span>
      </header>
      {tasks.length === 0 ? (
        <EmptyState
          title={`${label} is empty`}
          message={`Tasks marked “${label}” will appear here.`}
        />
      ) : (
        <div className="task-card-list">
          {tasks.map((task) => {
            const assigneeName =
              task.assigneeId === ''
                ? 'Unassigned'
                : assigneeNames.get(task.assigneeId) ?? 'Former member'
            return (
              <TaskCard
                key={task.id}
                task={task}
                assigneeName={assigneeName}
                pendingAction={pendingActions[task.id] ?? null}
                onEdit={onEdit}
                onDelete={onDelete}
                onStatusChange={onStatusChange}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}
