import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  authErrorMessage,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from "../../services/auth";
import { useAuth } from "../../contexts/useAuth";

interface RedirectState {
  from?: string;
}

export function LoginForm() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as RedirectState | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={redirectTo} replace />;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      navigate(redirectTo, { replace: true });
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(() => signInWithEmail(email, password));
  }

  async function handleReset() {
    setError("");
    setNotice("");
    if (email.trim() === "") {
      setError("Enter your email first.");
      return;
    }
    try {
      await sendPasswordReset(email);
      setNotice("Password reset email sent.");
    } catch (caught) {
      setError(authErrorMessage(caught));
    }
  }

  return (
    <div>
      <h1>Sign in</h1>
      <form onSubmit={handleSubmit}>
        <div>
          <label>
            Email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
        </div>
        <div>
          <label>
            Password{" "}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
        </div>
        <button className="button button-primary" type="submit" disabled={busy}>Sign in</button>
      </form>
      <button className="button button-secondary" type="button" onClick={() => void run(signInWithGoogle)} disabled={busy}>
        Sign in with Google
      </button>
      <button className="button button-tertiary" type="button" onClick={() => void handleReset()} disabled={busy}>
        Forgot password
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p>{notice}</p>}
      <p>
        No account? <Link to="/register">Register</Link>
      </p>
    </div>
  );
}
