import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { createGroup, createTask, getMyGroups } from "../services/db";
import { UNASSIGNED } from "../constants/firestore";
import { assertEmulatorsReady } from "./emulatorGuard";
import { signInAs, writeSyntheticProfile } from "./emulatorAccounts";
import type { SyntheticAccount } from "./emulatorAccounts";
import { SEED_GROUPS, SEED_TASKS, SEED_USERS } from "./syntheticData";

/**
 * DEVELOPMENT ONLY. Seeds the emulators through the real service layer, signing in as each
 * synthetic user in turn so every write passes the same security rules as the app.
 */

export type Logger = (line: string) => void;

export interface SeedSummary {
  users: number;
  groups: number;
  tasks: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function lookup(map: ReadonlyMap<string, string>, key: string): string {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Unknown seed key "${key}".`);
  return value;
}

function accountFor(key: string): SyntheticAccount {
  const account = SEED_USERS.find((user) => user.key === key);
  if (!account) throw new Error(`Unknown seed user "${key}".`);
  return account;
}

export async function seedEmulator(log: Logger): Promise<SeedSummary> {
  await assertEmulatorsReady();
  const seededAt = Date.now();

  const uids = new Map<string, string>();
  for (const account of SEED_USERS) {
    const uid = await signInAs(account);
    await writeSyntheticProfile(uid, account);
    uids.set(account.key, uid);
    log(`User ${account.email} (${uid})`);
  }

  const groupIds = new Map<string, string>();
  for (const group of SEED_GROUPS) {
    const ownerUid = await signInAs(accountFor(group.ownerKey));
    const existing = await getMyGroups();
    if (existing.items.some((item) => item.ownerId === ownerUid && item.name === group.name)) {
      throw new Error(`"${group.name}" already exists. Clear emulator data before seeding again.`);
    }
    const groupId = await createGroup({
      name: group.name,
      memberIds: group.memberKeys.map((key) => lookup(uids, key)),
    });
    groupIds.set(group.key, groupId);
    log(`Group "${group.name}" (${groupId})`);
  }

  for (const task of SEED_TASKS) {
    await signInAs(accountFor(task.creatorKey));
    await createTask(lookup(groupIds, task.groupKey), {
      title: task.title,
      description: task.description,
      status: task.status,
      assigneeId: task.assigneeKey === null ? UNASSIGNED : lookup(uids, task.assigneeKey),
      dueDate: task.dueInDays === null ? null : new Date(seededAt + task.dueInDays * DAY_MS),
    });
  }
  log(`Created ${SEED_TASKS.length} tasks`);

  await signOut(auth);
  return { users: SEED_USERS.length, groups: SEED_GROUPS.length, tasks: SEED_TASKS.length };
}
