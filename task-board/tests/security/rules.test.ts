import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";

const PROJECT_ID = "cs4411-group34-firebase";
const ROOT = resolve(__dirname, "../../..");
let env: RulesTestEnvironment;

const users = {
  owner: { uid: "owner", email: "owner@example.com" },
  member: { uid: "member", email: "member@example.com" },
  outsider: { uid: "outsider", email: "outsider@example.com" },
};
type UserKey = keyof typeof users;

function fs(key: UserKey) {
  const user = users[key];
  return env.authenticatedContext(user.uid, { email: user.email }).firestore();
}

function rtdb(key: UserKey) {
  const user = users[key];
  return env.authenticatedContext(user.uid, { email: user.email }).database();
}

function profile(key: UserKey) {
  return {
    displayName: key,
    email: users[key].email,
    photoURL: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function newTask(createdBy: string, extra: Record<string, unknown> = {}) {
  return {
    title: "Write report",
    description: "",
    status: "todo",
    assigneeId: "",
    dueDate: null,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  };
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(ROOT, "firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
    database: {
      rules: readFileSync(resolve(ROOT, "database.rules.json"), "utf8"),
      host: "127.0.0.1",
      port: 9000,
    },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, "users/owner"), {
      displayName: "owner", email: users.owner.email, photoURL: "", createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, "groups/g1"), {
      name: "Group 1", ownerId: "owner", memberIds: ["owner", "member"], createdAt: now,
    });
    await setDoc(doc(db, "groups/g1/tasks/t1"), {
      title: "Existing", description: "", status: "todo", assigneeId: "member",
      dueDate: now, createdBy: "member", createdAt: now, updatedAt: now,
    });
  });
});

describe("users", () => {
  test("a user can create their own profile", async () => {
    await assertSucceeds(setDoc(doc(fs("member"), "users/member"), profile("member")));
  });
  test("a user cannot create someone else's profile", async () => {
    await assertFails(setDoc(doc(fs("member"), "users/outsider"), profile("outsider")));
  });
  test("the profile email must match the signed-in email", async () => {
    await assertFails(
      setDoc(doc(fs("member"), "users/member"), { ...profile("member"), email: "owner@example.com" }),
    );
  });
  test("extra profile fields are rejected", async () => {
    await assertFails(setDoc(doc(fs("member"), "users/member"), { ...profile("member"), role: "admin" }));
  });
  test("createdAt cannot be backdated on create", async () => {
    await assertFails(
      setDoc(doc(fs("member"), "users/member"), {
        ...profile("member"),
        createdAt: Timestamp.fromDate(new Date("2020-01-01")),
      }),
    );
  });
  test("a profile update that keeps createdAt is allowed", async () => {
    await assertSucceeds(
      updateDoc(doc(fs("owner"), "users/owner"), { displayName: "New name", updatedAt: serverTimestamp() }),
    );
  });
  test("createdAt cannot be backdated on update", async () => {
    await assertFails(
      updateDoc(doc(fs("owner"), "users/owner"), {
        createdAt: Timestamp.fromDate(new Date("2020-01-01")),
        updatedAt: serverTimestamp(),
      }),
    );
  });
  test("signed-in users can read profiles", async () => {
    await assertSucceeds(getDoc(doc(fs("outsider"), "users/owner")));
  });
  test("signed-out users cannot read profiles", async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "users/owner")));
  });
  test("profiles cannot be deleted", async () => {
    await assertFails(deleteDoc(doc(fs("owner"), "users/owner")));
  });
});

describe("groups", () => {
  test("a user can create a group they own", async () => {
    await assertSucceeds(
      setDoc(doc(fs("outsider"), "groups/g2"), {
        name: "Mine", ownerId: "outsider", memberIds: ["outsider"], createdAt: serverTimestamp(),
      }),
    );
  });
  test("a group cannot be created for another owner", async () => {
    await assertFails(
      setDoc(doc(fs("outsider"), "groups/g2"), {
        name: "Fake", ownerId: "owner", memberIds: ["owner", "outsider"], createdAt: serverTimestamp(),
      }),
    );
  });
  test("the owner must be a member", async () => {
    await assertFails(
      setDoc(doc(fs("outsider"), "groups/g2"), {
        name: "No owner", ownerId: "outsider", memberIds: ["member"], createdAt: serverTimestamp(),
      }),
    );
  });
  test("extra group fields are rejected", async () => {
    await assertFails(
      setDoc(doc(fs("outsider"), "groups/g2"), {
        name: "Extra", ownerId: "outsider", memberIds: ["outsider"], createdAt: serverTimestamp(), public: true,
      }),
    );
  });
  test("members can read the group", async () => {
    await assertSucceeds(getDoc(doc(fs("member"), "groups/g1")));
  });
  test("non-members cannot read the group", async () => {
    await assertFails(getDoc(doc(fs("outsider"), "groups/g1")));
  });
  test("listing groups requires the memberIds filter", async () => {
    await assertFails(getDocs(collection(fs("member"), "groups")));
    await assertSucceeds(
      getDocs(query(collection(fs("member"), "groups"), where("memberIds", "array-contains", "member"))),
    );
  });
  test("the owner can add a member", async () => {
    await assertSucceeds(updateDoc(doc(fs("owner"), "groups/g1"), { memberIds: arrayUnion("outsider") }));
  });
  test("a non-owner member cannot add members", async () => {
    await assertFails(updateDoc(doc(fs("member"), "groups/g1"), { memberIds: arrayUnion("outsider") }));
  });
  test("an outsider cannot add themselves", async () => {
    await assertFails(updateDoc(doc(fs("outsider"), "groups/g1"), { memberIds: arrayUnion("outsider") }));
  });
  test("a member can leave the group", async () => {
    await assertSucceeds(updateDoc(doc(fs("member"), "groups/g1"), { memberIds: arrayRemove("member") }));
  });
  test("a member can leave and unassign their tasks in one batch", async () => {
    const db = fs("member");
    const batch = writeBatch(db);
    batch.update(doc(db, "groups/g1"), { memberIds: arrayRemove("member") });
    batch.update(doc(db, "groups/g1/tasks/t1"), { assigneeId: "", updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
  test("a member cannot remove someone else", async () => {
    await assertFails(updateDoc(doc(fs("member"), "groups/g1"), { memberIds: arrayRemove("owner") }));
  });
  test("a member cannot rename the group while leaving", async () => {
    await assertFails(
      updateDoc(doc(fs("member"), "groups/g1"), { memberIds: arrayRemove("member"), name: "Hijacked" }),
    );
  });
  test("the owner cannot remove themselves", async () => {
    await assertFails(updateDoc(doc(fs("owner"), "groups/g1"), { memberIds: arrayRemove("owner") }));
  });
  test("ownership cannot be transferred", async () => {
    await assertFails(updateDoc(doc(fs("owner"), "groups/g1"), { ownerId: "member" }));
  });
  test("the owner can rename the group", async () => {
    await assertSucceeds(updateDoc(doc(fs("owner"), "groups/g1"), { name: "Renamed" }));
  });
  test("a non-owner cannot rename the group", async () => {
    await assertFails(updateDoc(doc(fs("member"), "groups/g1"), { name: "Renamed" }));
  });
  test("only the owner can delete the group", async () => {
    await assertFails(deleteDoc(doc(fs("member"), "groups/g1")));
    await assertSucceeds(deleteDoc(doc(fs("owner"), "groups/g1")));
  });
});

describe("tasks", () => {
  const tasks = (key: UserKey) => collection(fs(key), "groups/g1/tasks");

  test("a member can create a valid task", async () => {
    await assertSucceeds(setDoc(doc(tasks("member")), newTask("member")));
  });
  test("a non-member cannot create a task", async () => {
    await assertFails(setDoc(doc(tasks("outsider")), newTask("outsider")));
  });
  test("createdBy must be the signed-in user", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("owner")));
  });
  test("extra task fields are rejected", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("member", { priority: "high" })));
  });
  test("missing task fields are rejected", async () => {
    const task: Record<string, unknown> = newTask("member");
    delete task.description;
    await assertFails(setDoc(doc(tasks("member")), task));
  });
  test("the UI label is not a valid status", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("member", { status: "To Do" })));
  });
  test("titles over 200 characters are rejected", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("member", { title: "a".repeat(201) })));
  });
  test("the assignee can be empty or a member", async () => {
    await assertSucceeds(setDoc(doc(tasks("member")), newTask("member", { assigneeId: "" })));
    await assertSucceeds(setDoc(doc(tasks("member")), newTask("member", { assigneeId: "owner" })));
  });
  test("the assignee cannot be a non-member", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("member", { assigneeId: "outsider" })));
  });
  test("the client cannot choose updatedAt", async () => {
    await assertFails(setDoc(doc(tasks("member")), newTask("member", { updatedAt: Timestamp.now() })));
  });
  test("members can read tasks", async () => {
    await assertSucceeds(getDocs(tasks("owner")));
    await assertSucceeds(getDoc(doc(fs("owner"), "groups/g1/tasks/t1")));
  });
  test("non-members cannot read tasks", async () => {
    await assertFails(getDocs(tasks("outsider")));
    await assertFails(getDoc(doc(fs("outsider"), "groups/g1/tasks/t1")));
  });
  test("a member can change the status", async () => {
    await assertSucceeds(
      updateDoc(doc(fs("owner"), "groups/g1/tasks/t1"), { status: "done", updatedAt: serverTimestamp() }),
    );
  });
  test("createdBy cannot be changed", async () => {
    await assertFails(
      updateDoc(doc(fs("owner"), "groups/g1/tasks/t1"), { createdBy: "owner", updatedAt: serverTimestamp() }),
    );
  });
  test("an update must set updatedAt to the server time", async () => {
    await assertFails(updateDoc(doc(fs("owner"), "groups/g1/tasks/t1"), { status: "done" }));
  });
  test("reassigning to a non-member is rejected", async () => {
    await assertFails(
      updateDoc(doc(fs("owner"), "groups/g1/tasks/t1"), { assigneeId: "outsider", updatedAt: serverTimestamp() }),
    );
  });
  test("a task assigned to a removed member can still be edited", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "groups/g1"), { memberIds: ["owner"] });
    });
    await assertSucceeds(
      updateDoc(doc(fs("owner"), "groups/g1/tasks/t1"), { status: "done", updatedAt: serverTimestamp() }),
    );
  });
  test("a removed member loses access to the group's tasks", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "groups/g1"), { memberIds: ["owner"] });
    });
    await assertFails(getDoc(doc(fs("member"), "groups/g1/tasks/t1")));
    await assertFails(getDocs(collection(fs("member"), "groups/g1/tasks")));
  });
  test("the creator can delete their task", async () => {
    await assertSucceeds(deleteDoc(doc(fs("member"), "groups/g1/tasks/t1")));
  });
  test("the group owner can delete any task", async () => {
    await assertSucceeds(deleteDoc(doc(fs("owner"), "groups/g1/tasks/t1")));
  });
  test("other members cannot delete someone else's task", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "groups/g1/tasks/t2"), {
        ...newTask("owner"), createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
    });
    await assertFails(deleteDoc(doc(fs("member"), "groups/g1/tasks/t2")));
  });
});

describe("my tasks across groups", () => {
  test("a user can list tasks assigned to them", async () => {
    await assertSucceeds(
      getDocs(
        query(collectionGroup(fs("member"), "tasks"), where("assigneeId", "==", "member"), orderBy("dueDate")),
      ),
    );
  });
  test("a user cannot list tasks assigned to someone else", async () => {
    await assertFails(
      getDocs(query(collectionGroup(fs("outsider"), "tasks"), where("assigneeId", "==", "member"))),
    );
  });
  test("a user cannot list every task", async () => {
    await assertFails(getDocs(collectionGroup(fs("member"), "tasks")));
  });
});

describe("presence (Realtime Database)", () => {
  const connection = () => ({ connectedAt: { ".sv": "timestamp" } });

  test("a user can add their own connection record", async () => {
    await assertSucceeds(rtdb("member").ref("status/member/connections/c1").set(connection()));
  });
  test("a user can remove their own connection record", async () => {
    await rtdb("member").ref("status/member/connections/c1").set(connection());
    await assertSucceeds(rtdb("member").ref("status/member/connections/c1").remove());
  });
  test("a user cannot add a connection for someone else", async () => {
    await assertFails(rtdb("member").ref("status/owner/connections/c1").set(connection()));
  });
  test("signed-out users cannot write presence", async () => {
    await assertFails(
      env.unauthenticatedContext().database().ref("status/member/connections/c1").set(connection()),
    );
  });
  test("connectedAt must be the server time", async () => {
    await assertFails(rtdb("member").ref("status/member/connections/c1").set({ connectedAt: 123 }));
  });
  test("extra connection fields are rejected", async () => {
    await assertFails(
      rtdb("member").ref("status/member/connections/c1").set({ ...connection(), device: "phone" }),
    );
  });
  test("the old state/lastChanged format is rejected", async () => {
    await assertFails(
      rtdb("member").ref("status/member").set({ state: "online", lastChanged: { ".sv": "timestamp" } }),
    );
  });
  test("a user cannot wipe all of their connections at once", async () => {
    await assertFails(rtdb("member").ref("status/member/connections").remove());
  });
  test("signed-in users can read all presence", async () => {
    await assertSucceeds(rtdb("outsider").ref("status").get());
  });
  test("signed-out users cannot read presence", async () => {
    await assertFails(env.unauthenticatedContext().database().ref("status").get());
  });
});
