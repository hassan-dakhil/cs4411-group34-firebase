import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { serverTimestamp, setDoc } from "firebase/firestore";
import { app, auth } from "../firebase";
import { userDoc } from "../services/db/paths";
import { EMULATOR_HOSTS, assertEmulatorsReady } from "./emulatorGuard";

/**
 * DEVELOPMENT ONLY. Synthetic Auth Emulator accounts. Writing `users/{uid}` here stands in for
 * the authentication workstream's profile creation and is not production code.
 */

/** Emulator-only password for synthetic accounts. */
export const SYNTHETIC_PASSWORD = "emulator-only-password";

export interface SyntheticAccount {
  key: string;
  displayName: string;
  email: string;
}

/** Signs in as the account, creating it in the Auth Emulator the first time. Returns the UID. */
export async function signInAs(account: SyntheticAccount): Promise<string> {
  await assertEmulatorsReady();
  try {
    const created = await createUserWithEmailAndPassword(auth, account.email, SYNTHETIC_PASSWORD);
    return created.user.uid;
  } catch (error) {
    if (error instanceof FirebaseError && error.code === "auth/email-already-in-use") {
      const signedIn = await signInWithEmailAndPassword(auth, account.email, SYNTHETIC_PASSWORD);
      return signedIn.user.uid;
    }
    throw error;
  }
}

/** Must be called while signed in as `uid`: the rules only allow writing your own profile. */
export async function writeSyntheticProfile(uid: string, account: SyntheticAccount): Promise<void> {
  await setDoc(userDoc(uid), {
    displayName: account.displayName,
    email: account.email,
    photoURL: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** Deletes every document and account in the emulators. The live project is never touched. */
export async function clearEmulatorData(): Promise<void> {
  await assertEmulatorsReady();
  await signOut(auth);
  const projectId = app.options.projectId;
  if (!projectId) throw new Error("VITE_FIREBASE_PROJECT_ID is not set.");
  const endpoints = [
    `http://${EMULATOR_HOSTS.firestore}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
    `http://${EMULATOR_HOSTS.auth}/emulator/v1/projects/${projectId}/accounts`,
  ];
  for (const endpoint of endpoints) {
    const response = await fetch(endpoint, { method: "DELETE" });
    if (!response.ok) throw new Error(`DELETE ${endpoint} returned ${response.status}.`);
  }
}
