import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  TITLE_MAX_LENGTH,
  UNASSIGNED,
} from '../../constants/firestore'
import type {
  NewTaskInput,
  TaskRecord,
  TaskStatus,
  UserProfileRecord,
} from '../../types/firestore'

export type TaskFormValues = Required<
  Pick<
    NewTaskInput,
    'title' | 'description' | 'status' | 'assigneeId' | 'dueDate'
  >
>

interface TaskFormProps {
  task?: TaskRecord
  members: UserProfileRecord[]
  onSave: (values: TaskFormValues) => Promise<void>
  onCancel: () => void
}

interface TaskFormValidationErrors {
  title?: string
  dueDate?: string
}

export function formatDateForInput(date: Date | null | undefined): string {
  if (!date) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export function TaskForm({ task, members, onSave, onCancel }: TaskFormProps) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo')
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? UNASSIGNED)
  const [dueDate, setDueDate] = useState(
    formatDateForInput(task?.dueDate?.toDate()),
  )
  const [validationErrors, setValidationErrors] =
    useState<TaskFormValidationErrors>({})
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const nextValidationErrors: TaskFormValidationErrors = {}
    if (title.trim() === '') {
      nextValidationErrors.title = 'Enter a task title.'
    }

    const dueDateValue = dueDate
      ? new Date(`${dueDate}T00:00:00`)
      : null
    if (
      dueDate &&
      (dueDateValue === null ||
        Number.isNaN(dueDateValue.getTime()) ||
        formatDateForInput(dueDateValue) !== dueDate)
    ) {
      nextValidationErrors.dueDate = 'Enter a valid due date or clear the field.'
    }

    setValidationErrors(nextValidationErrors)
    if (Object.keys(nextValidationErrors).length > 0) return

    setError('')
    setIsSaving(true)

    try {
      await onSave({
        title: title.trim(),
        description,
        status,
        assigneeId,
        dueDate: dueDateValue,
      })
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form className="task-form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="task-form-heading">
        <h3>{task ? 'Edit task' : 'Create task'}</h3>
        <button
          className="button button-secondary"
          type="button"
          onClick={onCancel}
          disabled={isSaving}
        >
          Cancel
        </button>
      </div>
      <label>
        Title
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={TITLE_MAX_LENGTH}
          aria-invalid={Boolean(validationErrors.title)}
          aria-describedby={validationErrors.title ? 'task-title-error' : undefined}
        />
        {validationErrors.title && (
          <span className="field-error" id="task-title-error" role="alert">
            {validationErrors.title}
          </span>
        )}
      </label>
      <label>
        Description
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
        />
      </label>
      <label>
        Status
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as TaskStatus)}
        >
          {TASK_STATUSES.map((taskStatus) => (
            <option key={taskStatus} value={taskStatus}>
              {TASK_STATUS_LABELS[taskStatus]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Assignee
        <select
          value={assigneeId}
          onChange={(event) => setAssigneeId(event.target.value)}
        >
          <option value={UNASSIGNED}>Unassigned</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.displayName || member.email || member.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Due date
        <input
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
          aria-invalid={Boolean(validationErrors.dueDate)}
          aria-describedby={validationErrors.dueDate ? 'task-due-date-error' : undefined}
        />
        {validationErrors.dueDate && (
          <span className="field-error" id="task-due-date-error" role="alert">
            {validationErrors.dueDate}
          </span>
        )}
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={isSaving}>
        {isSaving ? 'Saving…' : task ? 'Save changes' : 'Create task'}
      </button>
    </form>
  )
}
