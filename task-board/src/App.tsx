import { useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth'
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore'
import { auth, db, googleProvider } from './firebase'
import type { UserDocument } from './types/frontend'
import './App.css'

function isUserDocument(value: unknown): value is UserDocument {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const profile = value as Record<string, unknown>

  return (
    typeof profile.displayName === 'string' &&
    typeof profile.email === 'string' &&
    typeof profile.photoURL === 'string' &&
    profile.createdAt instanceof Timestamp &&
    profile.updatedAt instanceof Timestamp
  )
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<UserDocument | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)

  useEffect(() => {
    let isMounted = true
    let authGeneration = 0
    let unsubscribeProfile: (() => void) | undefined

    const unsubscribeAuth = onAuthStateChanged(
      auth,
      (nextUser) => {
        const generation = ++authGeneration
        unsubscribeProfile?.()
        unsubscribeProfile = undefined
        setUser(nextUser)
        setProfile(null)
        setErrorMessage(null)

        if (!nextUser) {
          setIsLoading(false)
          return
        }

        setIsLoading(true)

        const loadProfile = async () => {
          const profileRef = doc(db, 'users', nextUser.uid)

          try {
            const existingProfile = await getDoc(profileRef)
            if (!isMounted || generation !== authGeneration) {
              return
            }

            const existingCreatedAt = existingProfile.data()?.createdAt
            await setDoc(
              profileRef,
              {
                displayName: nextUser.displayName ?? '',
                email: nextUser.email ?? '',
                photoURL: nextUser.photoURL ?? '',
                ...(existingCreatedAt instanceof Timestamp
                  ? {}
                  : { createdAt: serverTimestamp() }),
                updatedAt: serverTimestamp(),
              },
              { merge: true },
            )
            if (!isMounted || generation !== authGeneration) {
              return
            }

            unsubscribeProfile = onSnapshot(
              profileRef,
              (snapshot) => {
                if (!isMounted || generation !== authGeneration) {
                  return
                }

                const profileData = snapshot.data()
                if (!snapshot.exists() || !isUserDocument(profileData)) {
                  setErrorMessage(
                    'The user profile could not be read in the expected schema.',
                  )
                  setIsLoading(false)
                  return
                }

                setProfile(profileData)
                setErrorMessage(null)
                setIsLoading(false)
              },
              (error) => {
                if (isMounted && generation === authGeneration) {
                  setErrorMessage(
                    `Could not read your profile: ${getErrorMessage(error)}`,
                  )
                  setIsLoading(false)
                }
              },
            )
          } catch (error) {
            if (isMounted && generation === authGeneration) {
              setErrorMessage(
                `Could not load or update your profile: ${getErrorMessage(error)}`,
              )
              setIsLoading(false)
            }
          }
        }

        void loadProfile()
      },
      (error) => {
        setErrorMessage(`Could not read sign-in state: ${getErrorMessage(error)}`)
        setIsLoading(false)
      },
    )

    return () => {
      isMounted = false
      authGeneration += 1
      unsubscribeAuth()
      unsubscribeProfile?.()
    }
  }, [])

  const handleSignIn = async () => {
    setIsSigningIn(true)
    setErrorMessage(null)

    try {
      await signInWithPopup(auth, googleProvider)
    } catch (error) {
      setErrorMessage(`Could not sign in: ${getErrorMessage(error)}`)
    } finally {
      setIsSigningIn(false)
    }
  }

  const displayName =
    profile?.displayName || user?.displayName || user?.email || 'Signed-in user'

  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="brand" href="#dashboard">
          <span className="brand-mark" aria-hidden="true">
            T
          </span>
          <span>Task Board</span>
        </a>

        <nav className="primary-navigation" aria-label="Primary navigation">
          <a href="#dashboard" aria-current="page">
            Dashboard
          </a>
          <a href="#groups">Groups</a>
        </nav>

        <div className="account-summary">
          {user ? (
            <span className="account-name">{displayName}</span>
          ) : (
            <button
              className="button button-primary"
              type="button"
              onClick={handleSignIn}
              disabled={isSigningIn}
            >
              {isSigningIn ? 'Signing in…' : 'Sign in with Google'}
            </button>
          )}
        </div>
      </header>

      <main className="dashboard" id="dashboard">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Workspace</p>
            <h1>Dashboard</h1>
            <p className="page-description">
              Select a group to view and manage its tasks.
            </p>
          </div>
          {user && (
            <div className="signed-in-status">
              <span className="status-dot" aria-hidden="true" />
              Signed in
            </div>
          )}
        </div>

        {errorMessage && (
          <div className="error-banner" role="alert">
            <strong>Something went wrong.</strong>
            <span>{errorMessage}</span>
          </div>
        )}

        {isLoading ? (
          <section className="panel loading-panel" aria-live="polite">
            <span className="loading-indicator" aria-hidden="true" />
            <p>Loading your account…</p>
          </section>
        ) : user ? (
          <section className="panel group-panel" id="groups">
            <div className="panel-heading">
              <div>
                <h2>Your group</h2>
                <p>Group options will load from Firestore in the next step.</p>
              </div>
            </div>
            <label className="field-label" htmlFor="group-selection">
              Select a group
            </label>
            <select
              id="group-selection"
              value={selectedGroupId}
              onChange={(event) => setSelectedGroupId(event.target.value)}
            >
              <option value="">No groups loaded yet</option>
            </select>
            <p className="placeholder-note">
              The task board will appear after a group is selected.
            </p>
          </section>
        ) : (
          <section className="panel signed-out-panel">
            <p className="eyebrow">Welcome</p>
            <h2>Sign in to continue</h2>
            <p>Your groups and tasks will be available after you sign in.</p>
            <button
              className="button button-primary"
              type="button"
              onClick={handleSignIn}
              disabled={isSigningIn}
            >
              {isSigningIn ? 'Signing in…' : 'Sign in with Google'}
            </button>
          </section>
        )}
      </main>
    </div>
  )
}