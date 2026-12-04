import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { LoginForm } from './components/auth/LoginForm'
import { GroupTaskBoard } from './components/board/GroupTaskBoard'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { RegisterForm } from './components/auth/RegisterForm'
import { MembersPanel } from './components/groups/MembersPanel'
import { DeleteBoardButton } from './components/groups/DeleteBoardButton'
import { ConnectionIndicator } from './components/sync/ConnectionIndicator'
import { DevNetworkToggle } from './components/sync/DevNetworkToggle'
import { WriteFailureList } from './components/sync/WriteFailureList'
import { useAuth } from './contexts/useAuth'
import { useConnectionStatus } from './hooks/useConnectionStatus'
import { usePresenceTracking } from './hooks/usePresence'
import { signOutUser } from './services/auth'
import { useMyGroups } from './hooks/useMyGroups'
import { createGroup } from './services/db'
import './App.css'

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function AppHeader() {
  const { user } = useAuth()
  const [error, setError] = useState('')
  const presenceError = usePresenceTracking()
  const { browserOnline, realtimeDbConnected, simulatedOffline } = useConnectionStatus()
  const isOnline = browserOnline && realtimeDbConnected === true && !simulatedOffline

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

        <div className="account-summary">
          <ConnectionIndicator />
          {import.meta.env.DEV && <DevNetworkToggle />}
          {user ? (
            <>
              <div className="account-identity">
                <span className="account-name">
                  {user.displayName || user.email || 'Signed-in user'}
                </span>
                <span className="signed-in-status">
                  <span
                    className={`presence-dot ${isOnline ? 'is-online' : 'is-offline'}`}
                    aria-hidden="true"
                  />
                  Signed in
                </span>
              </div>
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
      {presenceError && (
        <div className="error-banner header-error" role="alert">
          <strong>Online status is unavailable.</strong>
          <span>{presenceError.message}</span>
        </div>
      )}
      <WriteFailureList />
    </>
  )
}

function Dashboard() {
  const { pathname } = useLocation()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [actionError, setError] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [reloadCount, setReloadCount] = useState(0)

  // Live, so a group the user is removed from disappears and its board (and task listener)
  // unmounts, instead of showing stale tasks until the next reload.
  const myGroups = useMyGroups(reloadCount)
  const groups = myGroups.data
  const isLoading = myGroups.status === 'loading'
  const error =
    actionError ||
    (myGroups.error ? `Could not load groups: ${getErrorMessage(myGroups.error)}` : '')

  async function handleCreateGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsCreating(true)

    try {
      const groupId = await createGroup({ name })
      setName('')
      setSelectedId(groupId)
    } catch (caught) {
      setError(`Could not create group: ${getErrorMessage(caught)}`)
    } finally {
      setIsCreating(false)
    }
  }

  function handleRetryGroups() {
    setError('')
    setReloadCount((count) => count + 1)
  }

  const selectedGroup = groups.find((group) => group.id === selectedId)
  const lostAccess = !isLoading && selectedId !== null && selectedGroup === undefined

  return (
    <main className="dashboard" id="dashboard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>{pathname === '/groups' ? 'Groups' : 'Dashboard'}</h1>
          <p className="page-description">
            Select a group to view its members and tasks.
          </p>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <strong>Something went wrong.</strong>
          <span>{error}</span>
          {error.startsWith('Could not load groups:') && (
            <button
              className="button button-secondary retry-button"
              type="button"
              onClick={handleRetryGroups}
            >
              Try again
            </button>
          )}
        </div>
      )}

      <section className="panel group-panel" id="groups">
        <div className="panel-heading">
          <div>
            <h2>Your groups</h2>
            <p>Choose a group or create one to get started.</p>
          </div>
        </div>

        <label className="field-label" htmlFor="group-selection">
          Select a group
        </label>
        <select
          id="group-selection"
          value={selectedId ?? ''}
          disabled={isLoading || groups.length === 0}
          onChange={(event) => setSelectedId(event.target.value || null)}
        >
          {isLoading ? (
            <option value="">Loading your groups…</option>
          ) : groups.length === 0 ? (
            <option value="">No groups yet</option>
          ) : (
            <>
              <option value="">Choose a group</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </>
          )}
        </select>

        {selectedGroup && (
          <DeleteBoardButton
            key={selectedGroup.id}
            group={selectedGroup}
            onDeleted={() => {
              setSelectedId((current) => current === selectedGroup.id ? null : current)
            }}
          />
        )}

        {!isLoading && groups.length === 0 && !error && (
          <p className="placeholder-note">
            You are not a member of any groups yet.
          </p>
        )}

        <form
          className="group-create-form"
          onSubmit={(event) => void handleCreateGroup(event)}
        >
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
        <>
          <section className="panel members-panel">
            <MembersPanel
              key={selectedGroup.id}
              groupId={selectedGroup.id}
              onLeft={() => {
                setError('')
                setSelectedId(null)
              }}
            />
          </section>
          <GroupTaskBoard key={selectedGroup.id} group={selectedGroup} />
        </>
      ) : (
        <p className="placeholder-note board-placeholder">
          {lostAccess
            ? 'You are no longer a member of the selected group.'
            : 'The task board will appear after a group is selected.'}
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
        <Route
          path="/login"
          element={
            <main className="dashboard auth-page">
              <section className="panel">
                <LoginForm />
              </section>
            </main>
          }
        />
        <Route
          path="/register"
          element={
            <main className="dashboard auth-page">
              <section className="panel">
                <RegisterForm />
              </section>
            </main>
          }
        />
        <Route element={<ProtectedRoute />}>
          <Route element={<Dashboard />}>
            <Route index element={null} />
            <Route path="/groups" element={null} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}
