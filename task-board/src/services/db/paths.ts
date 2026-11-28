import { collection, doc } from "firebase/firestore";
import { db } from "../../firebase";
import { COLLECTIONS } from "../../constants/firestore";
import { requireId } from "./validation";

/** References for every collection and document path in the shared schema. */

export function usersCollection() {
  return collection(db, COLLECTIONS.users);
}

export function userDoc(uid: string) {
  return doc(db, COLLECTIONS.users, requireId(uid, "uid"));
}

export function groupsCollection() {
  return collection(db, COLLECTIONS.groups);
}

export function groupDoc(groupId: string) {
  return doc(db, COLLECTIONS.groups, requireId(groupId, "groupId"));
}

export function tasksCollection(groupId: string) {
  return collection(db, COLLECTIONS.groups, requireId(groupId, "groupId"), COLLECTIONS.tasks);
}

export function taskDoc(groupId: string, taskId: string) {
  return doc(tasksCollection(groupId), requireId(taskId, "taskId"));
}
