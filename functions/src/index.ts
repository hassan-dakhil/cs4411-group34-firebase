/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */

import {setGlobalOptions} from "firebase-functions";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {initializeApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
// import {onRequest} from "firebase-functions/https";
// import * as logger from "firebase-functions/logger";

// Start writing functions
// https://firebase.google.com/docs/functions/typescript

// For cost control, you can set the maximum number of containers that can be
// running at the same time. This helps mitigate the impact of unexpected
// traffic spikes by instead downgrading performance. This limit is a
// per-function limit. You can override the limit for each function using the
// `maxInstances` option in the function's options, e.g.
// `onRequest({ maxInstances: 5 }, (req, res) => { ... })`.
// NOTE: setGlobalOptions does not apply to functions using the v1 API. V1
// functions should each use functions.runWith({ maxInstances: 10 }) instead.
// In the v1 API, each function can only serve one request per container, so
// this will be the maximum concurrent request count.
setGlobalOptions({maxInstances: 10});
initializeApp();
const db = getFirestore();

// export const helloWorld = onRequest((request, response) => {
//   logger.info("Hello logs!", {structuredData: true});
//   response.send("Hello from Firebase!");
// });
export const deleteTaskBoard = onCall(
  {timeoutSeconds: 540},
  async (request) => {
    const uid = request.auth?.uid;

    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in first.");
    }

    const groupId = request.data?.groupId;

    if (
      typeof groupId !== "string" ||
      !groupId.trim() ||
      groupId.includes("/")
    ) {
      throw new HttpsError("invalid-argument", "Invalid group ID.");
    }

    const groupRef = db.collection("groups").doc(groupId);

    // Verify ownership and mark the board as being deleted.
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(groupRef);

      if (!snapshot.exists) {
        throw new HttpsError("not-found", "Board no longer exists.");
      }

      if (snapshot.data()?.ownerId !== uid) {
        throw new HttpsError(
          "permission-denied",
          "Only the owner can delete this board.",
        );
      }

      transaction.update(groupRef, {deleting: true});
    });

    try {
      // Delete all tasks and their descendants first.
      await db.recursiveDelete(groupRef.collection("tasks"));

      // Delete the group after task cleanup succeeds.
      await groupRef.delete();

      return {deleted: true};
    } catch (error) {
      console.error("Board deletion failed:", error);

      throw new HttpsError(
        "internal",
        "Deletion did not finish. Retry deleting the board.",
      );
    }
  },
);
