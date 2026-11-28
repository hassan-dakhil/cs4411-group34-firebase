import { useContext } from "react";
import { AuthContext } from "./authContext";
import type { AuthState } from "./authContext";

export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (state === null) throw new Error("useAuth must be used inside AuthProvider.");
  return state;
}
