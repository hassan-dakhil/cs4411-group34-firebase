import { arrayRemove, collection, doc, getDocs, limit, query, updateDoc, where } from "firebase/firestore";
import { auth, db } from "../firebase";
import { COLLECTIONS } from "../constants/firestore";
import type { UserProfileRecord } from "../types/firestore";
import {
  DatabaseError,
  addGroupMember,
  getGroup,
  parseUserQuerySnapshot,
} from "./db";

function currentUid(): string {
  const user = auth.currentUser;
  if (!user) throw new DatabaseError("unauthenticated", "You must be signed in.");
  return user.uid;
}

export async function findUserByEmail(email: string): Promise<UserProfileRecord | null> {
  currentUid();
  const normalized = email.trim().toLowerCase();
  if (normalized === "") throw new DatabaseError("invalid-argument", "Enter an email address.");
  const snapshot = await getDocs(
    query(collection(db, COLLECTIONS.users), where("email", "==", normalized), limit(1)),
  );
  return parseUserQuerySnapshot(snapshot).items[0] ?? null;
}

export async function addMemberByEmail(groupId: string, email: string): Promise<UserProfileRecord> {
  const profile = await findUserByEmail(email);
  if (!profile) {
    throw new DatabaseError("not-found", "No user with that email has signed in yet.");
  }
  await addGroupMember(groupId, profile.id);
  return profile;
}

export async function leaveGroup(groupId: string): Promise<void> {
  const uid = currentUid();
  const group = await getGroup(groupId);
  if (!group) throw new DatabaseError("not-found", "That group no longer exists.");
  if (group.ownerId === uid) {
    throw new DatabaseError("invalid-argument", "The owner cannot leave their own group.");
  }
  await updateDoc(doc(db, COLLECTIONS.groups, groupId), { memberIds: arrayRemove(uid) });
}
