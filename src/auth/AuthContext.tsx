import type { Session as SupabaseSession } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { IDLE_TIMEOUT_MINUTES } from "../config/security";
import type { AuditAction, AuditLog } from "../lib/auditLog";
import { SESSION_KEY, authenticate, verifyToken } from "../lib/mockAuth";
import type { Permission, Role, StaffUser } from "../lib/permissions";
import { can as roleCan } from "../lib/permissions";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export type LoginResult = { ok: true } | { ok: false; message: string; retryAfterSeconds?: number };
type EndReason = "manual" | "timeout" | "expired";

interface LocalSession {
  user: StaffUser;
  token: string;
}

interface StaffProfileRow {
  id: string;
  staff_code: string;
  full_name: string;
  role: Role;
  active: boolean;
}

interface AuthContextValue {
  currentUser: StaffUser | null;
  role: Role | null;
  authMode: "supabase" | "local";
  authReady: boolean;
  login: (identifier: string, secret: string) => Promise<LoginResult>;
  logout: () => void;
  can: (permission: Permission) => boolean;
  /** Shown once on the login screen after an automatic sign-out. */
  notice: string | null;
  /** The shared audit trail (the admin viewer reads it; the secured service writes to it). */
  audit: AuditLog;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function storeToken(token: string | null): void {
  try {
    if (token === null) window.sessionStorage.removeItem(SESSION_KEY);
    else window.sessionStorage.setItem(SESSION_KEY, token);
  } catch {
    /* Session storage can be blocked; the session then lasts until the page reloads. */
  }
}

/** Sign-in events are logged on a best-effort basis: a broken audit store must not lock everyone out. */
function logAuth(audit: AuditLog, user: StaffUser | null, enteredId: string, action: AuditAction, detail: string): void {
  try {
    audit.append({
      actorId: user ? user.id : enteredId.trim().slice(0, 64) || "(blank)",
      actorName: user ? user.name : "unverified",
      actorRole: user ? user.role : "unknown",
      action,
      target: "session",
      detail
    });
  } catch {
    /* see above */
  }
}

async function fetchStaffProfile(userId: string): Promise<{ ok: true; user: StaffUser } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Supabase is not configured." };
  const { data, error } = await supabase
    .from("staff")
    .select("id, staff_code, full_name, role, active")
    .eq("id", userId)
    .maybeSingle();

  if (error) return { ok: false, message: error.message };
  if (!data) {
    return {
      ok: false,
      message: "Signed in, but no staff profile was found for this user. Add this user's Auth UUID to public.staff."
    };
  }
  const row = data as StaffProfileRow;
  if (!row.active) {
    return { ok: false, message: "This staff account is inactive. Contact an administrator." };
  }
  return { ok: true, user: { id: row.id, name: row.full_name, role: row.role } };
}

export function AuthProvider({ audit, children }: { audit: AuditLog; children: ReactNode }) {
  const authMode: "supabase" | "local" = isSupabaseConfigured && supabase ? "supabase" : "local";

  const [localSession, setLocalSession] = useState<LocalSession | null>(() => {
    if (authMode === "supabase") return null;
    const token = readStoredToken();
    const user = token ? verifyToken(token, Date.now()) : null;
    return token && user ? { user, token } : null;
  });
  const [supabaseUser, setSupabaseUser] = useState<StaffUser | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(authMode === "local");
  const [notice, setNotice] = useState<string | null>(null);

  const currentUser = authMode === "supabase" ? supabaseUser : localSession?.user ?? null;

  // Hydrate and subscribe to Supabase Auth session when configured.
  useEffect(() => {
    if (authMode !== "supabase" || !supabase) return;
    let active = true;
    const client = supabase;

    const applySession = async (nextSession: SupabaseSession | null): Promise<void> => {
      if (!nextSession?.user) {
        if (active) {
          setSupabaseUser(null);
          setAuthReady(true);
        }
        return;
      }

      const profile = await fetchStaffProfile(nextSession.user.id);
      if (!active) return;
      if (profile.ok) {
        setSupabaseUser(profile.user);
      } else {
        setSupabaseUser(null);
        setNotice(profile.message);
        void client.auth.signOut();
      }
      setAuthReady(true);
    };

    void client.auth.getSession().then(({ data }) => applySession(data.session));

    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      void applySession(nextSession);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [authMode]);

  const endSession = useCallback(
    (user: StaffUser, reason: EndReason): void => {
      logAuth(
        audit,
        user,
        user.id,
        reason === "manual" ? "auth.logout" : "auth.session_timeout",
        reason === "manual" ? "Signed out" : reason === "timeout" ? "Signed out after inactivity" : "Session expired"
      );
      if (authMode === "supabase" && supabase) {
        setSupabaseUser(null);
        void supabase.auth.signOut();
      } else {
        storeToken(null);
        setLocalSession(null);
      }
      if (reason === "timeout") setNotice(`You were signed out after ${IDLE_TIMEOUT_MINUTES} minutes without activity.`);
      if (reason === "expired") setNotice("Your session expired. Please sign in again.");
    },
    [audit, authMode]
  );

  const login = useCallback(
    async (identifier: string, secret: string): Promise<LoginResult> => {
      if (authMode === "supabase" && supabase) {
        const email = identifier.trim();
        const { data, error } = await supabase.auth.signInWithPassword({ email, password: secret });
        if (error || !data.user) {
          logAuth(audit, null, email, "auth.login_failed", error?.message ?? "Invalid email or password");
          return { ok: false, message: error?.message ?? "Email or password is incorrect." };
        }

        const profile = await fetchStaffProfile(data.user.id);
        if (!profile.ok) {
          await supabase.auth.signOut();
          return { ok: false, message: profile.message };
        }

        logAuth(audit, profile.user, email, "auth.login", "Signed in (Supabase Auth)");
        setNotice(null);
        setSupabaseUser(profile.user);
        return { ok: true };
      }

      const result = authenticate(window.sessionStorage, identifier, secret, Date.now());
      if (result.ok) {
        logAuth(audit, result.user, identifier, "auth.login", "Signed in");
        storeToken(result.token);
        setNotice(null);
        setLocalSession({ user: result.user, token: result.token });
        return { ok: true };
      }
      if (result.reason === "invalid") logAuth(audit, null, identifier, "auth.login_failed", "Wrong staff ID or PIN");
      else if (result.newlyLocked) logAuth(audit, null, identifier, "auth.lockout", "Locked after repeated failed sign-ins");
      return {
        ok: false,
        message: result.message,
        ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
      };
    },
    [audit, authMode]
  );

  const logout = useCallback((): void => {
    if (currentUser) endSession(currentUser, "manual");
  }, [currentUser, endSession]);

  // While signed in: sign out after inactivity (and check token expiry in local mode).
  useEffect(() => {
    if (!currentUser) return;
    let lastActivity = Date.now();
    const touch = (): void => {
      lastActivity = Date.now();
    };
    const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, touch, { passive: true }));

    const timer = window.setInterval(() => {
      const now = Date.now();
      if (authMode === "local" && localSession && verifyToken(localSession.token, now) === null) {
        endSession(currentUser, "expired");
      } else if (now - lastActivity > IDLE_TIMEOUT_MINUTES * 60_000) {
        endSession(currentUser, "timeout");
      }
    }, 15_000);

    return () => {
      events.forEach((name) => window.removeEventListener(name, touch));
      window.clearInterval(timer);
    };
  }, [authMode, currentUser, endSession, localSession]);

  const value = useMemo<AuthContextValue>(() => {
    const role = currentUser ? currentUser.role : null;
    return {
      currentUser,
      role,
      authMode,
      authReady,
      login,
      logout,
      can: (permission) => roleCan(role, permission),
      notice,
      audit
    };
  }, [currentUser, authMode, authReady, login, logout, notice, audit]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) throw new Error("useAuth must be used inside <AuthProvider>.");
  return value;
}

/*
Mentor Defense Sheet
1. Dual mode: when `.env.local` has Supabase credentials, `AuthProvider` uses real Supabase Auth
   (`signInWithPassword`, real JWTs, `onAuthStateChange`) and loads the staff role from `public.staff`.
   Without `.env.local`, it keeps the original local demo PIN login.
2. Security: hiding buttons is only UX — PostgreSQL Row Level Security checks `auth.uid()` and the
   caller's role in `public.staff` on every query and RPC.
*/
