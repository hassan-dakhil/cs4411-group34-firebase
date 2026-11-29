import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { authErrorMessage, registerWithEmail } from "../../services/auth";
import { useAuth } from "../../contexts/useAuth";

export function RegisterForm() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to="/" replace />;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await registerWithEmail(displayName, email, password);
      navigate("/", { replace: true });
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1>Register</h1>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <div>
          <label>
            Display name{" "}
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
          </label>
        </div>
        <div>
          <label>
            Email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
        </div>
        <div>
          <label>
            Password{" "}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
          </label>
        </div>
        <button className="button button-primary" type="submit" disabled={busy}>Register</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        Already registered? <Link to="/login">Sign in</Link>
      </p>
    </div>
  );
}
