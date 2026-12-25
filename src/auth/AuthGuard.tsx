import type { ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { LoginScreen } from "./LoginScreen";

/**
 * Shows a brief loading state while restoring an active session, then shows the login screen
 * until someone has signed in. The dashboard never requests resident data while unauthenticated.
 */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { currentUser, authReady } = useAuth();
  if (!authReady) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-ivory px-4 text-navy">
        <p role="status" className="text-sm font-medium text-slate-600">
          Checking session…
        </p>
      </main>
    );
  }
  if (currentUser === null) return <LoginScreen />;
  return <>{children}</>;
}

/*
Mentor Defense Sheet
1. Responsibility: the gate. Wait for session restore, then no user means LoginScreen; a user means dashboard.
2. Explain it as: "Nothing under AuthGuard runs until Supabase confirms a signed-in staff member, which stops
   unauthenticated requests from hitting RLS-protected tables."
*/
