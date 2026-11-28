import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "firebase/auth";
import type { User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "../firebase";
import { COLLECTIONS } from "../constants/firestore";

export type SignOutHandler = () => Promise<void> | void;

const signOutHandlers = new Set<SignOutHandler>();

const AUTH_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  "auth/invalid-email": "That email address is not valid.",
  "auth/missing-password": "Enter your password.",
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/user-not-found": "Incorrect email or password.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/email-already-in-use": "An account with that email already exists.",
  "auth/weak-password": "Password must be at least 6 characters.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
  "auth/cancelled-popup-request": "Google sign-in was cancelled.",
  "auth/popup-blocked": "The browser blocked the Google sign-in popup.",
  "auth/network-request-failed": "Network error. Check your connection.",
};

export function authErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    return AUTH_ERROR_MESSAGES[error.code] ?? error.message;
  }
  return error instanceof Error ? error.message : "Something went wrong.";
}

export async function syncUserProfile(user: User): Promise<void> {
  const ref = doc(db, COLLECTIONS.users, user.uid);
  const profile = {
    displayName: user.displayName ?? "",
    email: user.email ?? "",
    photoURL: user.photoURL ?? "",
    updatedAt: serverTimestamp(),
  };
  const snapshot = await getDoc(ref);
  if (snapshot.exists()) {
    await updateDoc(ref, profile);
  } else {
    await setDoc(ref, { ...profile, createdAt: serverTimestamp() });
  }
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string,
): Promise<User> {
  const name = displayName.trim();
  if (name === "") throw new Error("Enter a display name.");
  const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(user, { displayName: name });
  await syncUserProfile(user);
  return user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
  await syncUserProfile(user);
  return user;
}

export async function signInWithGoogle(): Promise<User> {
  const { user } = await signInWithPopup(auth, googleProvider);
  await syncUserProfile(user);
  return user;
}

export function sendPasswordReset(email: string): Promise<void> {
  return sendPasswordResetEmail(auth, email.trim());
}

export function addSignOutHandler(handler: SignOutHandler): () => void {
  signOutHandlers.add(handler);
  return () => {
    signOutHandlers.delete(handler);
  };
}

export async function signOutUser(): Promise<void> {
  await Promise.allSettled([...signOutHandlers].map((handler) => Promise.resolve().then(handler)));
  await signOut(auth);
}
