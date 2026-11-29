import { ref } from "firebase/database";
import { auth, db, rtdb } from "../firebase";

/**
 * DEVELOPMENT ONLY. Every seed, check and clear action calls assertEmulatorsReady() first,
 * so synthetic data can never be written to the live Firebase project.
 */

/** Must match firebase.json and the connect*Emulator calls in src/firebase/index.ts. */
export const EMULATOR_HOSTS = {
  auth: "127.0.0.1:9099",
  firestore: "127.0.0.1:8080",
  database: "127.0.0.1:9000",
} as const;

export interface EmulatorCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/** Firestore has no public emulator getter; toJSON() exposes the active client settings. */
function firestoreSettings(): { host: string | null; usingEmulator: boolean } {
  const json: object = db.toJSON();
  const settings = "settings" in json ? json.settings : null;
  if (typeof settings !== "object" || settings === null) {
    return { host: null, usingEmulator: false };
  }
  const host = "host" in settings && typeof settings.host === "string" ? settings.host : null;
  const usingEmulator = "isUsingEmulator" in settings && settings.isUsingEmulator === true;
  return { host, usingEmulator };
}

/** A root reference stringifies to the URL of the server the Realtime Database SDK talks to. */
function realtimeDbHost(): string | null {
  try {
    return new URL(ref(rtdb).toString()).host;
  } catch {
    return null;
  }
}

/** `no-cors` succeeds for any listening server, so this only proves the port is open. */
async function isReachable(url: string): Promise<boolean> {
  try {
    await fetch(url, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

export async function verifyEmulatorConnection(): Promise<EmulatorCheck[]> {
  const authConfig = auth.emulatorConfig;
  const authHost = authConfig ? `${authConfig.host}:${authConfig.port ?? ""}` : null;
  const firestore = firestoreSettings();
  const databaseHost = realtimeDbHost();
  const hostname = window.location.hostname;
  const [authUp, firestoreUp, databaseUp] = await Promise.all([
    isReachable(`http://${EMULATOR_HOSTS.auth}/`),
    isReachable(`http://${EMULATOR_HOSTS.firestore}/`),
    isReachable(`http://${EMULATOR_HOSTS.database}/.json`),
  ]);

  return [
    {
      label: "Running on the Vite dev server",
      ok: import.meta.env.DEV,
      detail: import.meta.env.DEV ? "development build" : "production build",
    },
    {
      label: "VITE_USE_EMULATORS is true",
      ok: import.meta.env.VITE_USE_EMULATORS === "true",
      detail: `VITE_USE_EMULATORS=${String(import.meta.env.VITE_USE_EMULATORS)}`,
    },
    {
      label: "Page served from localhost",
      ok: hostname === "localhost" || hostname === "127.0.0.1",
      detail: hostname,
    },
    {
      label: "Auth SDK connected to the Auth emulator",
      ok: authHost === EMULATOR_HOSTS.auth,
      detail: authHost ?? "not connected to an emulator",
    },
    {
      label: "Firestore SDK connected to the Firestore emulator",
      ok: firestore.usingEmulator && firestore.host === EMULATOR_HOSTS.firestore,
      detail: firestore.host ?? "unknown host",
    },
    {
      label: "Realtime Database SDK connected to the Database emulator",
      ok: databaseHost === EMULATOR_HOSTS.database,
      detail: databaseHost ?? "unknown host",
    },
    {
      label: "Auth emulator reachable",
      ok: authUp,
      detail: authUp ? `http://${EMULATOR_HOSTS.auth}` : "no response",
    },
    {
      label: "Firestore emulator reachable",
      ok: firestoreUp,
      detail: firestoreUp ? `http://${EMULATOR_HOSTS.firestore}` : "no response",
    },
    {
      label: "Database emulator reachable",
      ok: databaseUp,
      detail: databaseUp ? `http://${EMULATOR_HOSTS.database}` : "no response",
    },
  ];
}

export async function assertEmulatorsReady(): Promise<void> {
  const failed = (await verifyEmulatorConnection()).filter((check) => !check.ok);
  if (failed.length > 0) {
    throw new Error(`Refusing to write: ${failed.map((check) => check.label).join("; ")}.`);
  }
}
