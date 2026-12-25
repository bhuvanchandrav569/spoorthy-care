import { isSupabaseConfigured } from "../lib/supabase";
import type { IMedicationService } from "./IMedicationService";
import { initializeStorage, LocalStorageMedicationService } from "./LocalStorageMedicationService";
import { SupabaseMedicationService } from "./SupabaseMedicationService";

export type ServiceInitResult =
  | { ok: true; service: IMedicationService }
  | { ok: false; message: string };

/**
 * Controlled initialization:
 * - Uses SupabaseMedicationService when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.
 * - Falls back to LocalStorageMedicationService so the local demo keeps running without `.env.local`.
 */
export function createMedicationService(): ServiceInitResult {
  try {
    if (isSupabaseConfigured) {
      return { ok: true, service: new SupabaseMedicationService() };
    }
    initializeStorage(window.localStorage);
    return { ok: true, service: new LocalStorageMedicationService(window.localStorage) };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unable to start the data service.";
    return { ok: false, message };
  }
}

/*
Mentor Defense Sheet
1. Responsibility: the one place that chooses which IMedicationService implementation runs.
2. React concepts: none. main.tsx calls this once and passes the result down.
3. Explain it as: "Both implementations satisfy IMedicationService, so TypeScript proves the
   swap is safe. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local to use Supabase."
*/
