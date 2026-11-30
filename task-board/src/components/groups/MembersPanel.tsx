import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getGroup, getUserProfiles, removeGroupMember } from "../../services/db";
import { addMemberByEmail, leaveGroup } from "../../services/membership";
import { useAuth } from "../../contexts/useAuth";
import type { GroupRecord, UserProfileRecord } from "../../types/firestore";

interface MembersPanelProps {
  groupId: string;
  onLeft?: () => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

async function loadMembers(
  groupId: string,
): Promise<{ group: GroupRecord | null; profiles: Map<string, UserProfileRecord> }> {
  const group = await getGroup(groupId);
  if (!group) return { group, profiles: new Map() };
  const { items } = await getUserProfiles(group.memberIds);
  return { group, profiles: new Map(items.map((profile) => [profile.id, profile])) };
}

export function MembersPanel({ groupId, onLeft }: MembersPanelProps) {
  const { user } = useAuth();
  const [group, setGroup] = useState<GroupRecord | null>(null);
  const [profiles, setProfiles] = useState<Map<string, UserProfileRecord>>(new Map());
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let active = true;
    loadMembers(groupId)
      .then((result) => {
        if (!active) return;
        setGroup(result.group);
        setProfiles(result.profiles);
      })
      .catch((caught: unknown) => {
        if (active) setError(errorText(caught));
      });
    return () => {
      active = false;
    };
  }, [groupId, reloadCount]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setReloadCount((count) => count + 1);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    setBusy(true);
    setError("");
    try {
      await leaveGroup(groupId);
      onLeft?.();
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  }

  function handleAdd(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await addMemberByEmail(groupId, email);
      setEmail("");
    });
  }

  if (!group) return <div>{error ? <p role="alert">{error}</p> : <p>Loading members…</p>}</div>;

  const isOwner = user?.uid === group.ownerId;

  return (
    <div>
      <h2>Members of {group.name}</h2>
      <ul>
        {group.memberIds.map((memberId) => {
          const profile = profiles.get(memberId);
          const label = profile?.displayName || profile?.email || memberId;
          return (
            <li key={memberId}>
              {label}
              {memberId === group.ownerId && " (owner)"}
              {isOwner && memberId !== group.ownerId && (
                <button className="button button-danger" type="button" disabled={busy} onClick={() => void run(() => removeGroupMember(groupId, memberId))}>
                  Remove
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {isOwner ? (
        <form onSubmit={handleAdd}>
          <label>
            Add member by email{" "}
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>Add</button>
        </form>
      ) : (
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => void handleLeave()}>
          Leave group
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
