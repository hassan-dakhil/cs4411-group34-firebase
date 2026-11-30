import { useMemo } from "react";
import { usePresence } from "../../hooks/usePresence";
import type { UserProfileRecord } from "../../types/firestore";
import type { PresenceRecord } from "../../types/sync";
import "./sync.css";

interface OnlineMembersProps {
  members: UserProfileRecord[];
}

function describe(record: PresenceRecord | undefined): string {
  if (!record) return "checking…";
  if (record.connectionCount > 1) return `online (${record.connectionCount} connections)`;
  return record.state;
}

/** Presence dots for a group's members, derived from each member's open connections. */
export function OnlineMembers({ members }: OnlineMembersProps) {
  const uids = useMemo(() => members.map((member) => member.id), [members]);
  const { records, error } = usePresence(uids);

  if (members.length === 0) return null;
  if (error) return <p className="placeholder-note">Presence unavailable: {error.message}</p>;

  return (
    <ul className="online-members" aria-label="Member presence">
      {members.map((member) => {
        const record = records.get(member.id);
        const state = record?.state ?? "unknown";
        const name = member.displayName || member.email || member.id;
        return (
          <li key={member.id}>
            <span className={`presence-dot is-${state}`} aria-hidden="true" />
            {name}
            <span className="placeholder-note" style={{ margin: 0 }}>
              {describe(record)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
