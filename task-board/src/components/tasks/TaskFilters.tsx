import {
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  UNASSIGNED,
} from '../../constants/firestore'
import type { TaskStatus, UserProfileRecord } from '../../types/firestore'

export interface TaskFiltersValue {
  status: TaskStatus | 'all'
  assigneeId: string | null
  dueFrom: string
  dueThrough: string
  includeNoDeadline: boolean
}

interface TaskFiltersProps {
  filters: TaskFiltersValue
  members: UserProfileRecord[]
  onChange: (filters: TaskFiltersValue) => void
}

const ALL_ASSIGNEES = '__all_assignees__'

export const DEFAULT_TASK_FILTERS: TaskFiltersValue = {
  status: 'all',
  assigneeId: null,
  dueFrom: '',
  dueThrough: '',
  includeNoDeadline: false,
}

export function TaskFilters({ filters, members, onChange }: TaskFiltersProps) {
  function updateFilter<K extends keyof TaskFiltersValue>(
    key: K,
    value: TaskFiltersValue[K],
  ) {
    onChange({ ...filters, [key]: value })
  }

  return (
    <section className="panel board-filters" aria-label="Filter tasks">
      <label>
        Status
        <select
          value={filters.status}
          onChange={(event) =>
            updateFilter('status', event.target.value as TaskStatus | 'all')
          }
        >
          <option value="all">All statuses</option>
          {TASK_STATUSES.map((status) => (
            <option key={status} value={status}>
              {TASK_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Assignee
        <select
          value={filters.assigneeId ?? ALL_ASSIGNEES}
          onChange={(event) =>
            updateFilter(
              'assigneeId',
              event.target.value === ALL_ASSIGNEES ? null : event.target.value,
            )
          }
        >
          <option value={ALL_ASSIGNEES}>All assignees</option>
          <option value={UNASSIGNED}>Unassigned</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.displayName || member.email || member.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Due from
        <input
          type="date"
          value={filters.dueFrom}
          onChange={(event) => updateFilter('dueFrom', event.target.value)}
        />
      </label>
      <label>
        Due through
        <input
          type="date"
          min={filters.dueFrom || undefined}
          value={filters.dueThrough}
          onChange={(event) => updateFilter('dueThrough', event.target.value)}
        />
      </label>
      <label className="checkbox-filter">
        <input
          type="checkbox"
          checked={filters.includeNoDeadline}
          onChange={(event) =>
            updateFilter('includeNoDeadline', event.target.checked)
          }
        />
        Include tasks with no deadline
      </label>
      <button
        className="button button-tertiary clear-filters"
        type="button"
        onClick={() => onChange(DEFAULT_TASK_FILTERS)}
      >
        Clear filters
      </button>
    </section>
  )
}
