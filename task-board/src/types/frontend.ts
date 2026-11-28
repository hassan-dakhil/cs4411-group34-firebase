// Temporary UI-only schema types until Vinesh's shared types are available.
import type { Timestamp } from 'firebase/firestore'

export type TaskStatus = 'todo' | 'in_progress' | 'done'

export interface UserDocument {
  displayName: string
  email: string
  photoURL: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface GroupDocument {
  name: string
  ownerId: string
  memberIds: string[]
  createdAt: Timestamp
}

export interface TaskDocument {
  title: string
  description: string
  status: TaskStatus
  assigneeId: string
  dueDate: Timestamp
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}
