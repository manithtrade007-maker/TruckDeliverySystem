import { useState } from "react";
import { setToken, setRole } from "../lib/api.js";
import CambodiaBackground from "./CambodiaBackground.jsx";

export function LoginPage({ onLogin }) {
  const [form, setForm] = useState({ username: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Login failed."); return; }
      setToken(data.token);
      setRole(data.role);
      onLogin(data.role);
    } catch {
      setError("Cannot connect to server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen min-h-screen flex items-center justify-center p-4">
      <CambodiaBackground theme="nm" intensity={0.9} />
      <div className="login-content">
        <div className="login-form-panel">
          <h2 className="mb-5 text-base font-black text-white">Sign in to your account</h2>
          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid gap-1.5">
              <label className="text-xs font-black uppercase tracking-wide text-slate-300">Username</label>
              <input
                type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required
                value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="rounded-xl border border-[#6fb9c04d] bg-[#07111f] px-4 py-2.5 text-sm font-bold text-[#eaf6f8] placeholder-slate-400 outline-none focus:border-[#50e6d2] focus:ring-2 focus:ring-[#50e6d2]/20"
                placeholder="Enter username"
              />
            </div>
            <div className="grid gap-1.5">
              <label className="text-xs font-black uppercase tracking-wide text-slate-300">Password</label>
              <input
                type="password" autoComplete="current-password" required
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="rounded-xl border border-[#6fb9c04d] bg-[#07111f] px-4 py-2.5 text-sm font-bold text-[#eaf6f8] placeholder-slate-400 outline-none focus:border-[#50e6d2] focus:ring-2 focus:ring-[#50e6d2]/20"
                placeholder="Enter password"
              />
            </div>
            {error && <p className="rounded-lg bg-red-500/20 border border-red-500/30 px-3 py-2 text-xs font-black text-red-300">{error}</p>}
            <button
              type="submit" disabled={loading}
              className="mt-1 w-full rounded-xl bg-[#ffb84d] px-4 py-2.5 text-sm font-black text-[#07111f] shadow-lg shadow-amber-900/30 transition hover:bg-[#ffd078] disabled:opacity-60"
            >
              {loading ? "Signing in…" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
