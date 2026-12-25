import { useCallback } from "react";
import { setToken, setRole } from "../lib/api.js";
import CambodiaBackground from "./CambodiaBackground.jsx";

export function LoginPage({ onLogin }) {
  const authenticate = useCallback(async (username, password) => {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok) return false;
      setToken(data.token);
      setRole(data.role);
      onLogin(data.role);
      return true;
    } catch {
      return false;
    }
  }, [onLogin]);

  return (
    <main className="login-screen min-h-screen">
      <CambodiaBackground onAuthenticate={authenticate} />
    </main>
  );
}
