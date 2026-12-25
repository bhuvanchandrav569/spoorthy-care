import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { StartupError } from "./components/StartupError";
import "./index.css";
import { AuditLog } from "./lib/auditLog";
import { createMedicationService } from "./services/db";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root was not found in index.html.");

const init = createMedicationService();

createRoot(rootElement).render(
  <StrictMode>
    {init.ok ? <App service={init.service} audit={new AuditLog(window.localStorage)} /> : <StartupError message={init.message} />}
  </StrictMode>
);

/*
Mentor Defense Sheet
1. Responsibility: starts the data service and the audit log once, then mounts <App />. A corrupted save becomes a
   readable error screen instead of a blank page.
2. Explain it as: "main.tsx wires the layers: storage, service, audit, then the secured UI on top."
*/
