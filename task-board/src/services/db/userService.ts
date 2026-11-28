import { documentId, getDoc, getDocs, query, where } from "firebase/firestore";
import { IN_QUERY_LIMIT } from "../../constants/firestore";
import type { ParsedList, UserProfileRecord } from "../../types/firestore";
import { DatabaseError, attempt } from "./errors";
import { mergeParsedLists, parseUserProfile, parseUserQuerySnapshot } from "./parsers";
import { userDoc, usersCollection } from "./paths";
import { requireCurrentUid } from "./session";
import { uniqueIds } from "./validation";

/**
 * Read-only access to `users/{userId}`. Profile creation and updates belong to the
 * authentication workstream (Hassan). firestore.rules lets any signed-in user read profiles.
 */

/** Returns null when the user has no profile document. */
export async function getUserProfile(uid: string): Promise<UserProfileRecord | null> {
  requireCurrentUid();
  const snapshot = await attempt("Reading user profile", () => getDoc(userDoc(uid)));
  if (!snapshot.exists()) return null;
  const profile = parseUserProfile(snapshot);
  if (!profile) {
    throw new DatabaseError("invalid-data", `User profile ${uid} does not match the schema.`);
  }
  return profile;
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

/**
 * Looks up many profiles, for example to show member and assignee names. Runs one `in`
 * query per 30 IDs, in parallel. UIDs without a profile are simply absent from `items`,
 * and results are not returned in input order.
 */
export async function getUserProfiles(uids: readonly string[]): Promise<ParsedList<UserProfileRecord>> {
  requireCurrentUid();
  const unique = uniqueIds(uids, "uid");
  if (unique.length === 0) return { items: [], invalidIds: [] };
  const snapshots = await attempt("Reading user profiles", () =>
    Promise.all(
      chunk(unique, IN_QUERY_LIMIT).map((ids) =>
        getDocs(query(usersCollection(), where(documentId(), "in", ids))),
      ),
    ),
  );
  return mergeParsedLists(snapshots.map(parseUserQuerySnapshot));
}

/**
 * Throws invalid-argument if any UID has no profile document. Firestore has no foreign
 * keys, so this is the only check that member IDs refer to real users. It is not atomic
 * with the write that follows.
 */
export async function requireUserProfiles(uids: readonly string[]): Promise<void> {
  if (uids.length === 0) return;
  const { items } = await getUserProfiles(uids);
  const found = new Set(items.map((profile) => profile.id));
  const missing = uids.filter((uid) => !found.has(uid));
  if (missing.length > 0) {
    throw new DatabaseError("invalid-argument", `No user profile exists for: ${missing.join(", ")}.`);
  }
}
