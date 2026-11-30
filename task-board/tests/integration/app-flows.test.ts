import { get, ref } from "firebase/database";
import { serverTimestamp, setDoc, doc, collection } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { auth, db, rtdb } from "../../src/firebase";
import {
  authErrorMessage,
  registerWithEmail,
  signInWithEmail,
  signOutUser,
} from "../../src/services/auth";
import { addMemberByEmail, leaveGroup } from "../../src/services/membership";
import { startPresence } from "../../src/services/presence";
import { subscribeToGroupTasks } from "../../src/services/realtime/subscriptions";
import type { LiveSnapshot } from "../../src/services/realtime/subscriptions";
import {
  DatabaseError,
  createGroup,
  createTask,
  deleteTask,
  getGroup,
  getGroupTasks,
  getMyGroups,
  getTask,
  getUserProfile,
  removeGroupMember,
  updateTask,
} from "../../src/services/db";
import type { TaskRecord, TaskStatus } from "../../src/types/firestore";

const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID ?? "cs4411-group34-firebase";
const PASSWORD = "emulator-only-password";
const run = Date.now().toString(36);
const accounts = {
  owner: { name: "Owner", email: `owner-${run}@example.test` },
  member: { name: "Member", email: `member-${run}@example.test` },
  outsider: { name: "Outsider", email: `outsider-${run}@example.test` },
};
type AccountKey = keyof typeof accounts;
const uids: Partial<Record<AccountKey, string>> = {};

async function as(key: AccountKey): Promise<string> {
  if (auth.currentUser?.email === accounts[key].email) return auth.currentUser.uid;
  await signOutUser();
  const user = await signInWithEmail(accounts[key].email, PASSWORD);
  return user.uid;
}

async function expectCode(code: string, operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
  } catch (error) {
    const actual = error instanceof DatabaseError || (error as { code?: string }).code !== undefined
      ? String((error as { code: string }).code).replace(/^firestore\//, "")
      : "unknown";
    expect(actual).toBe(code);
    return;
  }
  throw new Error(`expected ${code}, but the operation succeeded`);
}

beforeAll(async () => {
  if (import.meta.env.VITE_USE_EMULATORS !== "true") throw new Error("Integration tests must run on the emulators.");
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: "DELETE" });
  for (const key of Object.keys(accounts) as AccountKey[]) {
    await signOutUser();
    const user = await registerWithEmail(accounts[key].name, accounts[key].email, PASSWORD);
    uids[key] = user.uid;
  }
  await signOutUser();
});

afterAll(async () => {
  await signOutUser();
});

describe("authentication and profiles", () => {
  test("registration creates a users/{uid} profile with the auth identity", async () => {
    const uid = await as("owner");
    const profile = await getUserProfile(uid);
    expect(profile?.email).toBe(accounts.owner.email);
    expect(profile?.displayName).toBe("Owner");
    expect(profile?.createdAt).not.toBeNull();
  });

  test("a wrong password gives a readable error", async () => {
    await signOutUser();
    let message = "";
    try {
      await signInWithEmail(accounts.owner.email, "wrong-password");
    } catch (error) {
      message = authErrorMessage(error);
    }
    expect(message).toBe("Incorrect email or password.");
  });

  test("signed-out database calls are rejected before reaching Firestore", async () => {
    await signOutUser();
    await expectCode("unauthenticated", () => getMyGroups());
  });
});

describe("groups, membership and tasks", () => {
  let groupId = "";
  let memberTaskId = "";

  test("the owner creates a group and sees it in their list", async () => {
    await as("owner");
    groupId = await createGroup({ name: "Integration group" });
    const { items } = await getMyGroups();
    expect(items.map((group) => group.id)).toContain(groupId);
  });

  test("an outsider cannot read the group", async () => {
    await as("outsider");
    await expectCode("permission-denied", () => getGroup(groupId));
    await expectCode("permission-denied", () => getGroupTasks(groupId));
  });

  test("the owner adds a member by email (case-insensitive)", async () => {
    await as("owner");
    const profile = await addMemberByEmail(groupId, accounts.member.email.toUpperCase());
    expect(profile.id).toBe(uids.member);
    const group = await getGroup(groupId);
    expect(group?.memberIds).toContain(uids.member);
  });

  test("an unknown email cannot be added", async () => {
    await as("owner");
    await expectCode("not-found", () => addMemberByEmail(groupId, `nobody-${run}@example.test`));
  });

  test("the member sees the group and creates a task assigned to themselves", async () => {
    const uid = await as("member");
    const { items } = await getMyGroups();
    expect(items.map((group) => group.id)).toContain(groupId);
    memberTaskId = await createTask(groupId, { title: "Member task", assigneeId: uid, dueDate: new Date("2026-12-05") });
    const task = await getTask(groupId, memberTaskId);
    expect(task?.createdBy).toBe(uid);
    expect(task?.status).toBe("todo");
  });

  test("invalid input is rejected by the service and by the rules", async () => {
    await as("member");
    await expectCode("invalid-argument", () =>
      updateTask(groupId, memberTaskId, { status: "Done" as unknown as TaskStatus }),
    );
    await expectCode("permission-denied", () =>
      setDoc(doc(collection(db, "groups", groupId, "tasks")), {
        title: "Raw", description: "", status: "todo", assigneeId: "", dueDate: null,
        createdBy: uids.member, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), priority: "high",
      }),
    );
  });

  test("a real-time listener receives a task created after it subscribed", async () => {
    await as("owner");
    const seen: LiveSnapshot<TaskRecord[]>[] = [];
    let unsubscribe = () => {};
    const confirmed = new Promise<void>((resolve, reject) => {
      unsubscribe = subscribeToGroupTasks(
        groupId,
        (snapshot) => {
          seen.push(snapshot);
          const task = snapshot.data.find((item) => item.title === "Live task");
          if (task && !snapshot.pendingIds.has(task.id)) resolve();
        },
        reject,
      );
    });
    await createTask(groupId, { title: "Live task" });
    await confirmed;
    unsubscribe();
    expect(seen.some((snapshot) => snapshot.data.some((task) => task.title === "Live task"))).toBe(true);
  });

  test("only the creator or the owner can delete a task", async () => {
    await as("member");
    const ownerTask = (await getGroupTasks(groupId)).items.find((task) => task.title === "Live task");
    expect(ownerTask).toBeDefined();
    await expectCode("permission-denied", () => deleteTask(groupId, ownerTask!.id));
    await as("owner");
    await deleteTask(groupId, ownerTask!.id);
    expect(await getTask(groupId, ownerTask!.id)).toBeNull();
  });

  test("removing a member unassigns their tasks and revokes their access", async () => {
    await as("owner");
    await removeGroupMember(groupId, uids.member!);
    const task = await getTask(groupId, memberTaskId);
    expect(task?.assigneeId).toBe("");
    await as("member");
    await expectCode("permission-denied", () => getGroupTasks(groupId));
    const { items } = await getMyGroups();
    expect(items.map((group) => group.id)).not.toContain(groupId);
  });

  test("a member can leave a group and their tasks are unassigned", async () => {
    await as("owner");
    await addMemberByEmail(groupId, accounts.member.email);
    await as("member");
    const taskId = await createTask(groupId, { title: "Before leaving", assigneeId: uids.member });
    await leaveGroup(groupId);
    await as("owner");
    expect((await getTask(groupId, taskId))?.assigneeId).toBe("");
  });

  test("the owner cannot leave or be removed", async () => {
    await as("owner");
    await expectCode("invalid-argument", () => leaveGroup(groupId));
    await expectCode("invalid-argument", () => removeGroupMember(groupId, uids.owner!));
  });
});

describe("presence", () => {
  test("presence is published while signed in and removed by signOutUser", async () => {
    const uid = await as("owner");
    const errors: Error[] = [];
    startPresence(uid, (error) => errors.push(error));
    const connections = ref(rtdb, `status/${uid}/connections`);
    let count = 0;
    for (let attempt = 0; attempt < 50 && count === 0; attempt += 1) {
      count = (await get(connections)).size;
      if (count === 0) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(count).toBe(1);
    await signOutUser();
    await signInWithEmail(accounts.outsider.email, PASSWORD);
    expect((await get(connections)).size).toBe(0);
    expect(errors).toEqual([]);
  });
});
