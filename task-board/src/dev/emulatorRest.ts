import { app, rtdb } from "../firebase";
import { EMULATOR_HOSTS, assertEmulatorsReady } from "./emulatorGuard";

/**
 * DEVELOPMENT ONLY. Stands in for a second client by calling the emulators' REST APIs
 * directly, so the page under test can stay offline while "someone else" writes.
 * "Bearer owner" is the emulators' admin token: it bypasses security rules, and only the
 * emulators accept it.
 */

const ADMIN_TOKEN = "Bearer owner";

type RestValue = string | readonly string[];

function encode(value: RestValue): object {
  return typeof value === "string"
    ? { stringValue: value }
    : { arrayValue: { values: value.map((item) => ({ stringValue: item })) } };
}

function documentUrl(path: string, params: URLSearchParams): string {
  const projectId = app.options.projectId;
  if (!projectId) throw new Error("VITE_FIREBASE_PROJECT_ID is not set.");
  return `http://${EMULATOR_HOSTS.firestore}/v1/projects/${projectId}/databases/(default)/documents/${path}?${params}`;
}

async function patchDocument(path: string, fields: Record<string, RestValue>, params: URLSearchParams): Promise<void> {
  await assertEmulatorsReady();
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, encode(value)])) };
  const response = await fetch(documentUrl(path, params), {
    method: "PATCH",
    headers: { Authorization: ADMIN_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`PATCH ${path} returned ${response.status}: ${await response.text()}`);
}

/** Overwrites only the given fields of an existing Firestore document. */
export function adminUpdateDocument(path: string, fields: Record<string, RestValue>): Promise<void> {
  const params = new URLSearchParams({ "currentDocument.exists": "true" });
  for (const field of Object.keys(fields)) params.append("updateMask.fieldPaths", field);
  return patchDocument(path, fields, params);
}

/** Creates or replaces a document with exactly these fields, bypassing the schema rules. */
export function adminSetDocument(path: string, fields: Record<string, RestValue>): Promise<void> {
  return patchDocument(path, fields, new URLSearchParams());
}

export async function adminDeleteDocument(path: string): Promise<void> {
  await assertEmulatorsReady();
  const response = await fetch(documentUrl(path, new URLSearchParams()), {
    method: "DELETE",
    headers: { Authorization: ADMIN_TOKEN },
  });
  if (!response.ok) throw new Error(`DELETE ${path} returned ${response.status}: ${await response.text()}`);
}

/**
 * The emulator serves each database instance as a namespace: the `ns` query parameter of an
 * emulator URL, or the first label of a real database host. It applies database.rules.json
 * only to the project's default instance (`<projectId>-default-rtdb`).
 */
export function realtimeDbNamespace(): string {
  const url = rtdb.app.options.databaseURL;
  if (!url) throw new Error("VITE_FIREBASE_DATABASE_URL is not set.");
  const parsed = new URL(url);
  return parsed.searchParams.get("ns") ?? parsed.hostname.split(".")[0];
}

/** Reads a Realtime Database path on the server, independent of this page's own connection. */
export async function adminReadRealtimeDb(path: string): Promise<unknown> {
  await assertEmulatorsReady();
  const namespace = realtimeDbNamespace();
  const url = `http://${EMULATOR_HOSTS.database}/${path}.json?ns=${encodeURIComponent(namespace)}`;
  const response = await fetch(url, { headers: { Authorization: ADMIN_TOKEN }, cache: "no-store" });
  if (!response.ok) throw new Error(`GET ${path} returned ${response.status}: ${await response.text()}`);
  return response.json();
}
