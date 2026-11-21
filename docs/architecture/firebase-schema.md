# Firebase Schema

This is the deployed Firestore schema. All workstreams must use these collection paths, field names and values. Do not change the schema or the security rules without group agreement.

## Collections

```
users/{userId}
groups/{groupId}
groups/{groupId}/tasks/{taskId}
```

Use `groups` and `groupId` in all application code, never `projects` or `projectId`.

## Documents

### `users/{userId}`

| Field | Type | Notes |
|---|---|---|
| `displayName` | string | |
| `email` | string | |
| `photoURL` | string | |
| `createdAt` | timestamp | `serverTimestamp()` |
| `updatedAt` | timestamp | `serverTimestamp()` |

The document ID is the user's Firebase Authentication UID. A user can only write their own document.

### `groups/{groupId}`

| Field | Type | Notes |
|---|---|---|
| `name` | string | |
| `ownerId` | string | Auth UID of the creator |
| `memberIds` | string[] | Auth UIDs, must include the owner |
| `createdAt` | timestamp | `serverTimestamp()` |

Only members can read a group. Only the owner can update or delete it.

### `groups/{groupId}/tasks/{taskId}`

| Field | Type | Notes |
|---|---|---|
| `title` | string | Required, 1 to 200 characters |
| `description` | string | |
| `status` | string | `todo`, `in_progress` or `done` |
| `assigneeId` | string | Auth UID |
| `dueDate` | timestamp | |
| `createdBy` | string | Auth UID |
| `createdAt` | timestamp | `serverTimestamp()` |
| `updatedAt` | timestamp | `serverTimestamp()` |

Task writes must contain only these fields. Any additional field causes the write to be rejected by the security rules. Only group members can read or write tasks.

## Task status

| Stored value | UI label |
|---|---|
| `todo` | To Do |
| `in_progress` | In Progress |
| `done` | Done |

Store only the values on the left. The labels are for display.

## Requirements

- Use `serverTimestamp()` for `createdAt` and `updatedAt` where applicable.
- Use Firebase Authentication UIDs for `ownerId`, `memberIds`, `assigneeId` and `createdBy`.
- Retrieve a user's groups with `where("memberIds", "array-contains", uid)`. Unrestricted reads of the `groups` collection are denied, because security rules are not filters.
- Reuse the existing Firebase initialization in `task-board/src/firebase/index.ts`. Do not call `initializeApp` anywhere else.
- Do not change the deployed database schema or security rules.

## Realtime Database

The Realtime Database is used only for online presence at `/status/{uid}`. Any signed-in user can read presence, and a user can only write their own status. Task and group data never goes in the Realtime Database.
