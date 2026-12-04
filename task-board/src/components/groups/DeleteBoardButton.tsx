import { useRef, useState } from 'react'
import { useAuth } from '../../contexts/useAuth'
import { useConnectionStatus } from '../../hooks/useConnectionStatus'
import { deleteTaskBoard } from '../../services/taskBoards'
import type { GroupRecord } from '../../types/firestore'

interface DeleteBoardButtonProps {
  group: GroupRecord
  onDeleted: () => void
}

export function DeleteBoardButton({ group, onDeleted }: DeleteBoardButtonProps) {
  const { user } = useAuth()
  const { browserOnline, simulatedOffline } = useConnectionStatus()
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState('')
  const deleting = useRef(false)
  const isOwner = user?.uid === group.ownerId
  const offline = !browserOnline || simulatedOffline

  async function handleDelete() {
    if (!isOwner || offline || deleting.current) return
    if (!window.confirm(
      `Delete board "${group.name}" and all its tasks for everyone? This cannot be undone.`,
    )) return

    deleting.current = true
    setIsDeleting(true)
    setError('')
    try {
      await deleteTaskBoard(group.id)
      onDeleted()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Please try again.')
    } finally {
      deleting.current = false
      setIsDeleting(false)
    }
  }

  if (!isOwner) return null

  return (
    <div style={{ marginTop: '1rem' }}>
      <button
        className="button button-danger"
        type="button"
        disabled={offline || isDeleting}
        title={offline ? 'Reconnect to delete this board.' : `Delete board "${group.name}"`}
        onClick={() => void handleDelete()}
      >
        {isDeleting ? 'Deleting board…' : 'Delete board'}
      </button>
      {error && <p role="alert">Could not delete board: {error}</p>}
    </div>
  )
}
