import { deleteApp, initializeApp } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase } from "firebase/database";
import type { Database } from "firebase/database";
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { app } from "../firebase";
import { EMULATOR_HOSTS, assertEmulatorsReady } from "./emulatorGuard";
import { SYNTHETIC_PASSWORD } from "./emulatorAccounts";
import type { SyntheticAccount } from "./emulatorAccounts";

/**
 * DEVELOPMENT ONLY. A second, independent Firebase client in the same page, like another tab
 * or device: its own auth session, Firestore instance (memory cache) and Realtime Database
 * connection, all connected to the emulators. The app's own Firebase instance is untouched.
 */
export interface SecondClient {
  uid: string;
  db: Firestore;
  rtdb: Database;
  close(): Promise<void>;
}

function hostAndPort(host: string): [string, number] {
  const [name, port] = host.split(":");
  return [name, Number(port)];
}

let counter = 0;

export async function openSecondClient(account: SyntheticAccount): Promise<SecondClient> {
  await assertEmulatorsReady();
  const second: FirebaseApp = initializeApp(app.options, `dev-second-client-${++counter}`);
  const secondAuth = getAuth(second);
  connectAuthEmulator(secondAuth, `http://${EMULATOR_HOSTS.auth}`, { disableWarnings: true });
  const db = initializeFirestore(second, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(db, ...hostAndPort(EMULATOR_HOSTS.firestore));
  const rtdb = getDatabase(second);
  connectDatabaseEmulator(rtdb, ...hostAndPort(EMULATOR_HOSTS.database));
  const credential = await signInWithEmailAndPassword(secondAuth, account.email, SYNTHETIC_PASSWORD);
  return {
    uid: credential.user.uid,
    db,
    rtdb,
    close: () => deleteApp(second),
  };
}
