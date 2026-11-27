import { FirebaseError } from "firebase/app";

export type DatabaseErrorCode =
  | "unauthenticated"
  | "invalid-argument"
  | "invalid-data"
  | "not-found"
  | "permission-denied"
  | "failed-precondition"
  | "unavailable"
  | "unknown";

const FIRESTORE_CODES: readonly DatabaseErrorCode[] = [
  "unauthenticated",
  "invalid-argument",
  "not-found",
  "permission-denied",
  "failed-precondition",
  "unavailable",
];

/**
 * The only error type thrown by src/services/db. `code` is safe to branch on in the UI;
 * `cause` holds the original Firebase error when there is one.
 *
 * - `invalid-argument`: input failed validation before anything was sent.
 * - `invalid-data`: a stored document does not match the shared schema.
 * - `failed-precondition`: usually a missing composite index (see firestore.indexes.json).
 */
export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode;

  constructor(code: DatabaseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DatabaseError";
    this.code = code;
  }
}

function isMappedCode(code: string): code is DatabaseErrorCode {
  return (FIRESTORE_CODES as readonly string[]).includes(code);
}

export function toDatabaseError(error: unknown, action: string): DatabaseError {
  if (error instanceof DatabaseError) return error;
  if (error instanceof FirebaseError) {
    const code = isMappedCode(error.code) ? error.code : "unknown";
    return new DatabaseError(code, `${action} failed: ${error.message}`, { cause: error });
  }
  const message = error instanceof Error ? error.message : String(error);
  return new DatabaseError("unknown", `${action} failed: ${message}`, { cause: error });
}

/** Runs a Firestore call and rethrows any failure as a DatabaseError. */
export async function attempt<T>(action: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toDatabaseError(error, action);
  }
}
