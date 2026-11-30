import { FirebaseError, deleteApp, initializeApp } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import type { Auth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  terminate,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { EMULATOR, assertEmulatorRunning, loadEnvFile } from "./env.ts";
import type { Target } from "./env.ts";

export interface BenchClient {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
  close(): Promise<void>;
}

const EMULATOR_ACCOUNT = { email: "bench-owner@example.test", password: "emulator-only-password" };

let clientCount = 0;

function liveCredentials(): { email: string; password: string } {
  const email = process.env.BENCH_EMAIL;
  const password = process.env.BENCH_PASSWORD;
  if (!email || !password) {
    throw new Error("Set BENCH_EMAIL and BENCH_PASSWORD for the live benchmark account.");
  }
  return { email, password };
}

async function signIn(auth: Auth, target: Target): Promise<string> {
  if (target === "live") {
    const { email, password } = liveCredentials();
    return (await signInWithEmailAndPassword(auth, email, password)).user.uid;
  }
  try {
    return (await signInWithEmailAndPassword(auth, EMULATOR_ACCOUNT.email, EMULATOR_ACCOUNT.password)).user.uid;
  } catch (error) {
    const missing =
      error instanceof FirebaseError &&
      (error.code === "auth/user-not-found" || error.code === "auth/invalid-credential");
    if (!missing) throw error;
    return (await createUserWithEmailAndPassword(auth, EMULATOR_ACCOUNT.email, EMULATOR_ACCOUNT.password)).user.uid;
  }
}

export async function openClient(target: Target): Promise<BenchClient> {
  if (target === "emulator") await assertEmulatorRunning();
  const env = loadEnvFile();
  clientCount += 1;
  const app = initializeApp(
    {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    },
    `bench-${clientCount}`,
  );
  const auth = getAuth(app);
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  if (target === "emulator") {
    connectAuthEmulator(auth, EMULATOR.authUrl, { disableWarnings: true });
    connectFirestoreEmulator(db, EMULATOR.firestoreHost, EMULATOR.firestorePort);
  }
  const uid = await signIn(auth, target);
  return {
    app,
    auth,
    db,
    uid,
    async close() {
      await terminate(db);
      await deleteApp(app);
    },
  };
}

export async function openClients(target: Target, count: number): Promise<BenchClient[]> {
  const clients: BenchClient[] = [];
  for (let index = 0; index < count; index += 1) clients.push(await openClient(target));
  return clients;
}

export async function closeAll(clients: readonly BenchClient[]): Promise<void> {
  await Promise.all(clients.map((client) => client.close()));
}
