// Temporary realtime bridge until Praveen's task subscription hook is available.
import { onSnapshot } from 'firebase/firestore'
import type { ParsedList, TaskRecord } from '../types/firestore'
import {
  SNAPSHOT_OPTIONS,
  buildGroupTasksQuery,
  parseTaskQuerySnapshot,
} from './db'

export function subscribeToGroupTasks(
  groupId: string,
  onTasks: (result: ParsedList<TaskRecord>) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(
    buildGroupTasksQuery(groupId),
    SNAPSHOT_OPTIONS,
    (snapshot) => onTasks(parseTaskQuerySnapshot(snapshot)),
    onError,
  )
}
