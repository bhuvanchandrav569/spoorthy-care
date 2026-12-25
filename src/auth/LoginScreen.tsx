import type { FormEvent } from "react";
import { useEffect, useId, useState } from "react";
import { SHOW_DEMO_CREDENTIALS } from "../config/security";
import { DEMO_ACCOUNTS } from "../data/staffDirectory";
import { useAuth } from "./AuthContext";

const FIELD =
  "min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-navy shadow-sm focus:border-teal-700 disabled:opacity-60";

export function LoginScreen() {
  const { login, notice, authMode } = useAuth();
  const isSupabase = authMode === "supabase";
  const uid = useId();
  const [identifier, setIdentifier] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // While locked out (local demo mode), tick once a second so the countdown is accurate.
  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lockedUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  const secondsLeft = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  const locked = secondsLeft > 0;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || locked) return;
    if (!identifier.trim() || !secret) {
      setError(isSupabase ? "Enter your email and password." : "Enter your staff ID and PIN.");
      return;
    }

    setBusy(true);
    setError(null);
    const result = await login(identifier, secret);
    if (!result.ok) {
      setError(result.message);
      setSecret("");
      if (result.retryAfterSeconds !== undefined) {
        const until = Date.now() + result.retryAfterSeconds * 1000;
        setNow(Date.now());
        setLockedUntil(until);
      }
      setBusy(false);
    }
    // On success the guard replaces this screen, so there is nothing more to update here.
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-ivory px-4 py-10 text-navy">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-xl border border-stone-300 bg-white shadow-xl lg:grid-cols-[1fr_1.1fr]">
        <aside className="flex flex-col justify-between gap-8 bg-navy p-8 text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-teal-300">Spoorthy Care</p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight">Medication administration record</h1>
            <p className="mt-3 text-sm text-slate-200">Spoorthy Old Age Home. Authorised staff only.</p>
          </div>
          <ul className="space-y-2 text-sm text-slate-200">
            <li>Every sign-in, dose and stock change is recorded with your ID and the time.</li>
            <li>Nurses record doses. Administrators and doctors manage prescriptions, stock and residents.</li>
            <li>You are signed out automatically after a period of inactivity.</li>
          </ul>
        </aside>

        <section className="p-8">
          <h2 className="text-xl font-semibold">Sign in</h2>
          <p className="mt-1 text-sm text-slate-600">
            {isSupabase ? "Use your Supabase staff email and password." : "Use your staff ID and PIN."}
          </p>

          {notice && (
            <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
              {notice}
            </p>
          )}

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor={`${uid}-id`} className="mb-1.5 block text-sm font-semibold">
                {isSupabase ? "Email" : "Staff ID"}
              </label>
              <input
                id={`${uid}-id`}
                type={isSupabase ? "email" : "text"}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                autoComplete={isSupabase ? "email" : "off"}
                autoCapitalize={isSupabase ? "none" : "characters"}
                spellCheck={false}
                disabled={busy}
                className={FIELD}
              />
            </div>

            <div>
              <label htmlFor={`${uid}-secret`} className="mb-1.5 block text-sm font-semibold">
                {isSupabase ? "Password" : "PIN"}
              </label>
              <input
                id={`${uid}-secret`}
                type={showSecret ? "text" : "password"}
                inputMode={isSupabase ? undefined : "numeric"}
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
                autoComplete={isSupabase ? "current-password" : "off"}
                maxLength={isSupabase ? 128 : 12}
                disabled={busy}
                className={FIELD}
              />
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={showSecret}
                  onChange={(event) => setShowSecret(event.target.checked)}
                  className="h-5 w-5 accent-teal-700"
                />
                {isSupabase ? "Show password" : "Show PIN"}
              </label>
            </div>

            {(error || locked) && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
                {locked ? `Too many attempts. Try again in ${secondsLeft} seconds.` : error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || locked}
              className="min-h-12 w-full rounded-lg bg-teal-700 px-5 font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {!isSupabase && SHOW_DEMO_CREDENTIALS && (
            <div className="mt-6 rounded-lg bg-stone-50 p-4 ring-1 ring-stone-300">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Demonstration accounts (testing only)</p>
              <ul className="mt-2 space-y-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      <strong>{account.title}:</strong> <span className="tabular-nums">{account.id} / {account.pin}</span>
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setIdentifier(account.id);
                        setSecret(account.pin);
                        setError(null);
                      }}
                      className="min-h-11 rounded-lg border border-stone-300 bg-white px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                    >
                      Fill in
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-4 text-xs text-slate-500">
            {isSupabase
              ? "Secured by Supabase Auth and PostgreSQL Row Level Security."
              : "Prototype sign-in with fictional staff and residents. It is not secure enough for real patient data."}
          </p>
        </section>
      </div>
    </main>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: collects credentials and calls login() from AuthContext.
2. Adapts cleanly: Email + Password when connected to Supabase, or Staff ID + PIN in local demo mode.
*/
