import { useMemo } from "react";
import { AuthGuard } from "./auth/AuthGuard";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import type { AuditLog } from "./lib/auditLog";
import { DashboardPage } from "./pages/DashboardPage";
import type { IMedicationService } from "./services/IMedicationService";
import { SecuredMedicationService } from "./services/SecuredMedicationService";

/** Builds the permission-checking, audit-writing service for whoever is signed in. */
function SignedInDashboard({ baseService, audit }: { baseService: IMedicationService; audit: AuditLog }) {
  const { currentUser } = useAuth();
  const service = useMemo(
    () => (currentUser ? new SecuredMedicationService(baseService, currentUser, audit) : null),
    [baseService, currentUser, audit]
  );
  if (service === null) return null;
  return <DashboardPage service={service} />;
}

export function App({ service, audit }: { service: IMedicationService; audit: AuditLog }) {
  return (
    <AuthProvider audit={audit}>
      <AuthGuard>
        <SignedInDashboard baseService={service} audit={audit} />
      </AuthGuard>
    </AuthProvider>
  );
}

/*
Mentor Defense Sheet
1. Responsibility: the top of the component tree and the wiring of security: AuthProvider (who is signed in) wraps
   AuthGuard (login wall) which wraps the dashboard. The dashboard receives a SecuredMedicationService created for
   the signed-in user, not the raw service.
2. React concepts: useMemo rebuilds that service only when the user changes, so signing in as someone else gives
   a fresh service bound to the new identity; context supplies the user to any component without prop drilling.
3. Explain it as: "Order matters: provider, then guard, then data. If the session ends, the guard swaps the
   dashboard for the login screen and the secured service is discarded."
*/
