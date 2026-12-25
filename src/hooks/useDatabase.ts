import { useCallback, useEffect, useState } from "react";
import type { IMedicationService } from "../services/IMedicationService";
import type { MedicationDatabase } from "../types";

export type DatabaseState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; database: MedicationDatabase };

export function useDatabase(service: IMedicationService): { state: DatabaseState; retry: () => void } {
  const [state, setState] = useState<DatabaseState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    const load = (): void => {
      service
        .getSnapshot()
        .then((database) => {
          if (active) setState({ status: "ready", database });
        })
        .catch((reason: unknown) => {
          if (active) {
            setState({
              status: "error",
              message: reason instanceof Error ? reason.message : "Unable to load data."
            });
          }
        });
    };

    load();
    const unsubscribe = service.subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [service, attempt]);

  const retry = useCallback((): void => {
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}

/*
Mentor Defense Sheet
1. Responsibility: connects React to the service: loads a snapshot and reloads on change.
2. React concepts: useEffect for the subscription (cleanup prevents leaks and double work under
   StrictMode); the `active` flag ignores late results; a discriminated union makes loading, error
   and ready impossible to mix up.
3. Explain it as: "Components never touch LocalStorage; they read through this hook."
*/
