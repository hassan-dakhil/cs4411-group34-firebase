import { useMemo, useState } from 'react'
import { TASK_STATUS_LABELS } from '../../constants/firestore'
import type {
  Task,
  TaskRecord,
  TaskStatus,
  UserProfileRecord,
} from '../../types/firestore'
import { EmptyState } from '../common/EmptyState'
import { TaskFilters } from '../tasks/TaskFilters'
import type { TaskFiltersValue } from '../tasks/TaskFilters'
import type { TaskCardPendingAction } from '../tasks/TaskCard'
import { BoardColumn } from './BoardColumn'

interface BoardProps {
  tasks: TaskRecord[]
  members: UserProfileRecord[]
  pendingActions: Readonly<Record<string, TaskCardPendingAction>>
  onEdit: (task: TaskRecord) => void
  onDelete: (task: TaskRecord) => void
  onStatusChange: (task: TaskRecord, status: TaskStatus) => void
}

const BOARD_COLUMNS: ReadonlyArray<{ status: TaskStatus; label: string }> = [
  { status: 'todo', label: TASK_STATUS_LABELS.todo },
  { status: 'in_progress', label: TASK_STATUS_LABELS.in_progress },
  { status: 'done', label: TASK_STATUS_LABELS.done },
]

function toLocalDateInput(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function Board({
  tasks,
  members,
  pendingActions,
  onEdit,
  onDelete,
  onStatusChange,
}: BoardProps) {
  const [filters, setFilters] = useState<TaskFiltersValue>({
    status: 'all',
    assigneeId: null,
    dueFrom: '',
    dueThrough: '',
    includeNoDeadline: false,
  })

  const assigneeNames = useMemo(
    () =>
      new Map(
        members.map((member) => [
          member.id,
          member.displayName || member.email || member.id,
        ]),
      ),
    [members],
  )

  const filteredTasks = useMemo(
    () =>
      tasks.filter((task: Task) => {
        if (filters.status !== 'all' && task.status !== filters.status) {
          return false
        }
        if (
          filters.assigneeId !== null &&
          task.assigneeId !== filters.assigneeId
        ) {
          return false
        }

        if (filters.dueFrom || filters.dueThrough) {
          if (task.dueDate === null) return filters.includeNoDeadline
          const dueDate = toLocalDateInput(task.dueDate.toDate())
          if (filters.dueFrom && dueDate < filters.dueFrom) return false
          if (filters.dueThrough && dueDate > filters.dueThrough) return false
        }

        return true
      }),
    [filters, tasks],
  )

  function handleStatusChange(task: TaskRecord, status: TaskStatus) {
    if (filters.status !== 'all') {
      setFilters((current) => ({ ...current, status: 'all' }))
    }
    onStatusChange(task, status)
  }

  return (
    <section className="task-board-section" aria-label="Task board">
      <div className="task-board-heading">
        <div>
          <h2>Tasks</h2>
          <p>Organize this group’s work by status.</p>
        </div>
      </div>

      <TaskFilters
        filters={filters}
        members={members}
        onChange={setFilters}
      />

      {tasks.length > 0 && filteredTasks.length === 0 && (
        <EmptyState
          title="No matching tasks"
          message="Adjust or clear the filters to see tasks."
        />
      )}

      <div className="kanban-columns">
        {BOARD_COLUMNS.map(({ status, label }) => (
          <BoardColumn
            key={status}
            status={status}
            label={label}
            tasks={filteredTasks.filter((task) => task.status === status)}
            assigneeNames={assigneeNames}
            pendingActions={pendingActions}
            onEdit={onEdit}
            onDelete={onDelete}
            onStatusChange={handleStatusChange}
          />
        ))}
      </div>
    </section>
  )
}
