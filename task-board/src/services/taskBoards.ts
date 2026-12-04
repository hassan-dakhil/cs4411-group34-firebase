import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { requireCurrentUid } from "./db/session";
import { requireId } from "./db/validation";

/** Deletes a board through the server, which verifies ownership and removes its tasks. */
export async function deleteTaskBoard(groupId: string): Promise<void> {
  requireCurrentUid();
  requireId(groupId, "groupId");

  const deleteBoard = httpsCallable<{ groupId: string }, { deleted: boolean }>(
    functions,
    "deleteTaskBoard",
    { timeout: 600_000 },
  );
  const result = await deleteBoard({ groupId });
  if (result.data?.deleted !== true) {
    throw new Error("Deletion could not be confirmed. Please refresh the board before retrying.");
  }
}
