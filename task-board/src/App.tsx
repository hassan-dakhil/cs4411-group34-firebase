import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { LoginForm } from './components/auth/LoginForm'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { RegisterForm } from './components/auth/RegisterForm'
import { MembersPanel } from './components/groups/MembersPanel'
import { useAuth } from './contexts/useAuth'
import { signOutUser } from './services/auth'
import { createGroup, getMyGroups } from './services/db'
import type { GroupRecord } from './types/firestore'
import './App.css'

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function AppHeader() {
  const { user } = useAuth()
  const [error, setError] = useState('')

  async function handleSignOut() {
    setError('')
    try {
      await signOutUser()
    } catch (caught) {
      setError(getErrorMessage(caught))
    }
  }

  return (
    <>
      <header className="app-header">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true">
            T
          </span>
          <span>Task Board</span>
        </Link>

        <nav className="primary-navigation" aria-label="Primary navigation">
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          {user && <a href="/#groups">Groups</a>}
        </nav>

        <div className="account-summary">
          {user ? (
            <>
              <span className="account-name">
                {user.displayName || user.email || 'Signed-in user'}
              </span>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => void handleSignOut()}
              >
                Sign out
              </button>
            </>
          ) : (
            <Link className="button button-primary" to="/login">
              Sign in
            </Link>
          )}
        </div>
      </header>
      {error && (
        <div className="error-banner header-error" role="alert">
          <strong>Could not sign out.</strong>
          <span>{error}</span>
        </div>
      )}
    </>
  )
}

function Dashboard() {
  const { user } = useAuth()
  const [groups, setGroups] = useState<GroupRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isCreating, setIsCreating] = useState(false)
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let active = true

    getMyGroups()
      .then(({ items }) => {
        if (!active) return
        setGroups(items)
        setSelectedId((currentId) =>
          currentId && items.some((group) => group.id === currentId)
            ? currentId
            : null,
        )
      })
      .catch((caught: unknown) => {
        if (active) setError(`Could not load groups: ${getErrorMessage(caught)}`)
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadCount])

  async function handleCreateGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsCreating(true)

    try {
      const groupId = await createGroup({ name })
      setName('')
      setError('')
      setSelectedId(groupId)
      setReloadCount((count) => count + 1)
    } catch (caught) {
      setError(`Could not create group: ${getErrorMessage(caught)}`)
    } finally {
      setIsCreating(false)
    }
  }

  const selectedGroup = groups.find((group) => group.id === selectedId)

  return (
    <main className="dashboard" id="dashboard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>Dashboard</h1>
          <p className="page-description">
            Select a group to view its members and tasks.
          </p>
        </div>
        <div className="signed-in-status">
          <span className="status-dot" aria-hidden="true" />
          Signed in as {user?.displayName || user?.email}
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <strong>Something went wrong.</strong>
          <span>{error}</span>
        </div>
      )}

      <section className="panel group-panel" id="groups">
        <div className="panel-heading">
          <div>
            <h2>Your groups</h2>
            <p>Choose a group or create one to get started.</p>
          </div>
        </div>

        {isLoading ? (
          <div className="loading-panel" aria-live="polite">
            <span className="loading-indicator" aria-hidden="true" />
            <p>Loading your groups…</p>
          </div>
        ) : groups.length === 0 ? (
          <p className="placeholder-note">You are not a member of any groups yet.</p>
        ) : (
          <ul className="group-list">
            {groups.map((group) => (
              <li key={group.id}>
                <button
                  className={`group-option${group.id === selectedId ? ' is-selected' : ''}`}
                  type="button"
                  aria-pressed={group.id === selectedId}
                  onClick={() => setSelectedId(group.id)}
                >
                  {group.name}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="group-create-form" onSubmit={(event) => void handleCreateGroup(event)}>
          <label className="field-label" htmlFor="new-group-name">
            Create a group
          </label>
          <div className="group-create-controls">
            <input
              id="new-group-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              required
            />
            <button
              className="button button-primary"
              type="submit"
              disabled={isCreating}
            >
              {isCreating ? 'Creating…' : 'Create group'}
            </button>
          </div>
        </form>
      </section>

      {selectedGroup ? (
        <section className="panel members-panel">
          <MembersPanel
            key={selectedGroup.id}
            groupId={selectedGroup.id}
            onLeft={() => {
              setError('')
              setSelectedId(null)
              setReloadCount((count) => count + 1)
            }}
          />
        </section>
      ) : (
        <p className="placeholder-note board-placeholder">
          The task board will appear after a group is selected.
        </p>
      )}
    </main>
  )
}

export default function App() {
  return (
    <div className="app-shell">
      <AppHeader />
      <Routes>
        <Route path="/login" element={<LoginForm />} />
        <Route path="/register" element={<RegisterForm />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<Dashboard />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}
