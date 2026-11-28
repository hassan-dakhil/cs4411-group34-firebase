import { auth } from "../../firebase";
import { DatabaseError } from "./errors";

/**
 * UID of the signed-in user. Ownership fields (`ownerId`, `createdBy`) are always taken
 * from here, never from caller input.
 *
 * `auth.currentUser` is null until Firebase Auth restores the session on page load, so
 * callers should wait for the auth state (Hassan's auth context) before calling services.
 */
export function requireCurrentUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new DatabaseError("unauthenticated", "You must be signed in to use the database.");
  }
  return user.uid;
}
