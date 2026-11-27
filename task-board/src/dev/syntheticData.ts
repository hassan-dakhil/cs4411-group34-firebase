import type { TaskStatus } from "../types/firestore";
import type { SyntheticAccount } from "./emulatorAccounts";

/**
 * DEVELOPMENT ONLY. Synthetic seed data. Deadlines are relative to the time of seeding so
 * overdue, upcoming and undated tasks always exist. `.test` addresses cannot receive email.
 */

export const SEED_USERS: readonly SyntheticAccount[] = [
  { key: "alice", displayName: "Alice Chen", email: "alice@example.test" },
  { key: "bob", displayName: "Bob Singh", email: "bob@example.test" },
  { key: "carmen", displayName: "Carmen Lopez", email: "carmen@example.test" },
  { key: "dev", displayName: "Dev Patel", email: "dev@example.test" },
];

export interface SeedGroup {
  key: string;
  name: string;
  ownerKey: string;
  memberKeys: string[];
}

export const SEED_GROUPS: readonly SeedGroup[] = [
  { key: "project", name: "CS4411 Group Project", ownerKey: "alice", memberKeys: ["bob", "carmen", "dev"] },
  { key: "study", name: "Databases Study Group", ownerKey: "bob", memberKeys: ["carmen"] },
  { key: "capstone", name: "Capstone Planning", ownerKey: "dev", memberKeys: ["alice"] },
];

export interface SeedTask {
  groupKey: string;
  creatorKey: string;
  title: string;
  description: string;
  status: TaskStatus;
  /** `null` means unassigned. */
  assigneeKey: string | null;
  /** Days from the seed time; negative is in the past, `null` means no deadline. */
  dueInDays: number | null;
}

export const SEED_TASKS: readonly SeedTask[] = [
  { groupKey: "project", creatorKey: "alice", title: "Draft Firestore schema", description: "Collections, fields and status values.", status: "done", assigneeKey: "alice", dueInDays: -10 },
  { groupKey: "project", creatorKey: "alice", title: "Write security rules", description: "Membership checks for groups and tasks.", status: "done", assigneeKey: "bob", dueInDays: -7 },
  { groupKey: "project", creatorKey: "bob", title: "Build task board layout", description: "Columns for each status.", status: "in_progress", assigneeKey: "carmen", dueInDays: 3 },
  { groupKey: "project", creatorKey: "carmen", title: "Presence indicator", description: "Show who is online in a group.", status: "in_progress", assigneeKey: "dev", dueInDays: -1 },
  { groupKey: "project", creatorKey: "alice", title: "Composite index review", description: "Check every query has an index.", status: "todo", assigneeKey: "alice", dueInDays: 2 },
  { groupKey: "project", creatorKey: "dev", title: "Offline sync experiment", description: "Edit while offline, then reconnect.", status: "todo", assigneeKey: "dev", dueInDays: 5 },
  { groupKey: "project", creatorKey: "bob", title: "Write report introduction", description: "", status: "todo", assigneeKey: null, dueInDays: 9 },
  { groupKey: "project", creatorKey: "carmen", title: "Collect latency measurements", description: "Query timings on seeded data.", status: "todo", assigneeKey: "bob", dueInDays: -2 },
  { groupKey: "project", creatorKey: "alice", title: "Pick presentation date", description: "", status: "todo", assigneeKey: null, dueInDays: null },
  { groupKey: "project", creatorKey: "dev", title: "Deploy to Firebase Hosting", description: "After the final review.", status: "todo", assigneeKey: "dev", dueInDays: 14 },
  { groupKey: "project", creatorKey: "alice", title: "Rehearse demo", description: "Two browsers side by side.", status: "todo", assigneeKey: "carmen", dueInDays: 12 },
  { groupKey: "project", creatorKey: "bob", title: "Archive old notes", description: "", status: "done", assigneeKey: null, dueInDays: null },
  { groupKey: "study", creatorKey: "bob", title: "Review B+ tree notes", description: "Chapters 10 and 11.", status: "done", assigneeKey: "bob", dueInDays: -4 },
  { groupKey: "study", creatorKey: "carmen", title: "Practice query optimization", description: "", status: "in_progress", assigneeKey: "carmen", dueInDays: 1 },
  { groupKey: "study", creatorKey: "bob", title: "Transactions problem set", description: "Serializability questions.", status: "todo", assigneeKey: "carmen", dueInDays: -3 },
  { groupKey: "study", creatorKey: "carmen", title: "Compare NoSQL data models", description: "Document, key-value, graph.", status: "todo", assigneeKey: "bob", dueInDays: 6 },
  { groupKey: "study", creatorKey: "bob", title: "Book a study room", description: "", status: "todo", assigneeKey: null, dueInDays: null },
  { groupKey: "study", creatorKey: "carmen", title: "Midterm review session", description: "", status: "todo", assigneeKey: null, dueInDays: 8 },
  { groupKey: "study", creatorKey: "bob", title: "Recovery and logging summary", description: "ARIES overview.", status: "in_progress", assigneeKey: "bob", dueInDays: 4 },
  { groupKey: "study", creatorKey: "carmen", title: "Share flashcards", description: "", status: "done", assigneeKey: "carmen", dueInDays: -6 },
  { groupKey: "capstone", creatorKey: "dev", title: "Write project proposal", description: "One page.", status: "done", assigneeKey: "dev", dueInDays: -14 },
  { groupKey: "capstone", creatorKey: "alice", title: "Interview stakeholders", description: "", status: "in_progress", assigneeKey: "alice", dueInDays: -2 },
  { groupKey: "capstone", creatorKey: "dev", title: "Choose tech stack", description: "", status: "in_progress", assigneeKey: "dev", dueInDays: 2 },
  { groupKey: "capstone", creatorKey: "alice", title: "Wireframes", description: "Main screens only.", status: "todo", assigneeKey: "alice", dueInDays: 7 },
  { groupKey: "capstone", creatorKey: "dev", title: "Set up repository", description: "", status: "todo", assigneeKey: null, dueInDays: null },
  { groupKey: "capstone", creatorKey: "alice", title: "Risk assessment", description: "", status: "todo", assigneeKey: "dev", dueInDays: -5 },
  { groupKey: "capstone", creatorKey: "dev", title: "Budget estimate", description: "", status: "todo", assigneeKey: "alice", dueInDays: 11 },
  { groupKey: "capstone", creatorKey: "alice", title: "Supervisor meeting notes", description: "", status: "done", assigneeKey: null, dueInDays: -1 },
];
