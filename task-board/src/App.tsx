import { useEffect, useState } from "react";
import { doc, setDoc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { signInWithPopup } from "firebase/auth";
import { auth, db, googleProvider } from "./firebase";

export default function App() {
  const [msg, setMsg] = useState("Not signed in");

  useEffect(() => auth.onAuthStateChanged(async (user) => {
    if (!user) return;
    const ref = doc(db, "users", user.uid);
    await setDoc(ref, { displayName: user.displayName, email: user.email,
                        updatedAt: serverTimestamp() }, { merge: true });
    onSnapshot(ref, (s) => setMsg(`Firestore OK: ${s.data()?.email}`));
  }), []);

  return (
    <div style={{ padding: 40 }}>
      <button onClick={() => signInWithPopup(auth, googleProvider)}>Sign in with Google</button>
      <p>{msg}</p>
    </div>
  );
}