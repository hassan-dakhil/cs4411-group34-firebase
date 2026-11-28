import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { LoginForm } from "./components/auth/LoginForm";
import { RegisterForm } from "./components/auth/RegisterForm";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { MembersPanel } from "./components/groups/MembersPanel";
import { useAuth } from "./contexts/useAuth";
import { signOutUser } from "./services/auth";
import { createGroup, getMyGroups } from "./services/db";
import type { GroupRecord } from "./types/firestore";

function PlaceholderHome() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let active = true;
    getMyGroups()
      .then(({ items }) => {
        if (active) setGroups(items);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : String(caught));
      });
    return () => {
      active = false;
    };
  }, [reloadCount]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const id = await createGroup({ name });
      setName("");
      setSelectedId(id);
      setReloadCount((count) => count + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  return (
    <div>
      <p>
        Signed in as {user?.displayName || user?.email}{" "}
        <button type="button" onClick={() => void signOutUser()}>Sign out</button>
      </p>
      <h2>My groups</h2>
      <ul>
        {groups.map((group) => (
          <li key={group.id}>
            <button type="button" onClick={() => setSelectedId(group.id)}>{group.name}</button>
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void handleCreate(event)}>
        <label>
          New group <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <button type="submit">Create</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {selectedId && (
        <MembersPanel
          key={selectedId}
          groupId={selectedId}
          onLeft={() => {
            setSelectedId(null);
            setReloadCount((count) => count + 1);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginForm />} />
      <Route path="/register" element={<RegisterForm />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<PlaceholderHome />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
