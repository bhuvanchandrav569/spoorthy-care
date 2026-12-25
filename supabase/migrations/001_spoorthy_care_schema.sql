-- ============================================================================
-- Spoorthy Care — Initial Supabase Schema Migration (001)
-- ============================================================================
-- What this migration creates:
--   1. Core tables:
--        - staff               (nurse & admin accounts linked to auth.users)
--        - residents           (elderly home residents; soft discharge only)
--        - medications         (shared medicine catalogue)
--        - prescriptions       (resident-specific dosage & daily schedule)
--        - inventory           (stock with CHECK (blister_pack_remaining >= 0))
--        - dose_logs           (history with UNIQUE (occurrence_id))
--        - stock_adjustments   (append-only manual stock adjustment ledger)
--        - audit_logs          (immutable trigger-populated change log)
--   2. Helper functions for role-based Row Level Security (RLS)
--   3. Triggers:
--        - immutable audit_logs for every change on inventory & dose_logs
--        - guard blocking UPDATE / DELETE on audit_logs
--   4. Atomic RPC functions (single PostgreSQL transaction each):
--        - administer_dose(...)
--        - adjust_inventory(...)
--        - update_prescription_bundle(...)
--        - discharge_resident(...)
--   5. Realtime publication for live multi-device updates
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  staff_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 80),
  role TEXT NOT NULL CHECK (role IN ('nurse', 'admin')),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.residents (
  id TEXT PRIMARY KEY DEFAULT ('res-' || replace(gen_random_uuid()::text, '-', '')),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  age INTEGER NOT NULL CHECK (age BETWEEN 1 AND 120),
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  medical_condition TEXT NOT NULL CHECK (char_length(btrim(medical_condition)) BETWEEN 1 AND 120),
  floor TEXT NOT NULL CHECK (floor IN ('Ground', '1', '2')),
  room_number TEXT NOT NULL CHECK (char_length(btrim(room_number)) BETWEEN 1 AND 10),
  avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'discharged')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  discharged_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.medications (
  id TEXT PRIMARY KEY DEFAULT ('med-' || replace(gen_random_uuid()::text, '-', '')),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  strength TEXT NOT NULL CHECK (char_length(btrim(strength)) BETWEEN 1 AND 40),
  form TEXT NOT NULL CHECK (form IN ('tablet', 'capsule', 'liquid', 'other')),
  pill_look TEXT CHECK (
    pill_look IS NULL OR pill_look IN (
      'round-white',
      'oval-white',
      'round-peach',
      'oval-peach',
      'capsule-blue'
    )
  ),
  packaging_image_url TEXT CHECK (
    packaging_image_url IS NULL OR packaging_image_url ~ '^https?://'
  ),
  instructions TEXT
);

CREATE TABLE IF NOT EXISTS public.prescriptions (
  id TEXT PRIMARY KEY DEFAULT ('rx-' || replace(gen_random_uuid()::text, '-', '')),
  resident_id TEXT NOT NULL REFERENCES public.residents(id),
  medication_id TEXT NOT NULL REFERENCES public.medications(id),
  dose_quantity NUMERIC(10, 2) NOT NULL CHECK (dose_quantity > 0),
  dose_unit TEXT NOT NULL CHECK (dose_unit IN ('tablet', 'capsule', 'ml', 'other')),
  scheduled_times TEXT[] NOT NULL CHECK (cardinality(scheduled_times) >= 1),
  instructions TEXT,
  start_date DATE NOT NULL,
  end_date DATE CHECK (end_date IS NULL OR end_date >= start_date),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory (
  id TEXT PRIMARY KEY DEFAULT ('inv-' || replace(gen_random_uuid()::text, '-', '')),
  medication_id TEXT NOT NULL UNIQUE REFERENCES public.medications(id),
  initial_quantity NUMERIC(12, 2) NOT NULL CHECK (initial_quantity >= 0),
  pack_size INTEGER NOT NULL DEFAULT 10 CHECK (pack_size >= 1),
  blister_pack_remaining NUMERIC(12, 2) NOT NULL CHECK (blister_pack_remaining >= 0),
  low_stock_threshold NUMERIC(12, 2) NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('tablet', 'capsule', 'ml', 'other')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dose_logs (
  id TEXT PRIMARY KEY DEFAULT ('log-' || replace(gen_random_uuid()::text, '-', '')),
  -- Deterministic key: prescription_id|YYYY-MM-DD|HH:mm — blocks duplicate logging
  occurrence_id TEXT NOT NULL UNIQUE,
  prescription_id TEXT NOT NULL REFERENCES public.prescriptions(id),
  resident_id TEXT NOT NULL REFERENCES public.residents(id),
  medication_id TEXT NOT NULL REFERENCES public.medications(id),
  status TEXT NOT NULL CHECK (status IN ('administered', 'skipped', 'refused')),
  local_date DATE NOT NULL,
  scheduled_time TEXT NOT NULL CHECK (scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  scheduled_at TIMESTAMPTZ NOT NULL,
  actual_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  quantity_recorded NUMERIC(10, 2) NOT NULL CHECK (quantity_recorded >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('tablet', 'capsule', 'ml', 'other')),
  staff_id UUID NOT NULL REFERENCES public.staff(id),
  staff_name TEXT,
  reason TEXT,
  CONSTRAINT dose_logs_reason_required CHECK (
    status = 'administered' OR (reason IS NOT NULL AND char_length(btrim(reason)) > 0)
  ),
  CONSTRAINT dose_logs_quantity_matches_status CHECK (
    (status = 'administered' AND quantity_recorded > 0)
    OR (status IN ('skipped', 'refused') AND quantity_recorded = 0)
  )
);

CREATE TABLE IF NOT EXISTS public.stock_adjustments (
  id TEXT PRIMARY KEY DEFAULT ('adj-' || replace(gen_random_uuid()::text, '-', '')),
  inventory_id TEXT NOT NULL REFERENCES public.inventory(id),
  quantity_change NUMERIC(12, 2) NOT NULL CHECK (quantity_change <> 0),
  quantity_after NUMERIC(12, 2) NOT NULL CHECK (quantity_after >= 0),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  staff_id UUID NOT NULL REFERENCES public.staff(id),
  staff_name TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  seq BIGSERIAL PRIMARY KEY,
  table_name TEXT NOT NULL CHECK (table_name IN ('inventory', 'dose_logs')),
  operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  record_id TEXT NOT NULL,
  actor_id UUID,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  old_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for fast dashboard snapshots and audit queries
CREATE INDEX IF NOT EXISTS idx_prescriptions_resident_id ON public.prescriptions(resident_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_medication_id ON public.prescriptions(medication_id);
CREATE INDEX IF NOT EXISTS idx_dose_logs_local_date ON public.dose_logs(local_date DESC);
CREATE INDEX IF NOT EXISTS idx_dose_logs_resident_id ON public.dose_logs(resident_id);
CREATE INDEX IF NOT EXISTS idx_dose_logs_medication_id ON public.dose_logs(medication_id);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_inventory_id ON public.stock_adjustments(inventory_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table_created ON public.audit_logs(table_name, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Auth / Role Helper Functions (SECURITY DEFINER avoids RLS recursion)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.staff
  WHERE id = auth.uid() AND active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_staff_role() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_staff_role() = 'admin';
$$;

CREATE OR REPLACE FUNCTION public.is_nurse()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_staff_role() = 'nurse';
$$;

REVOKE ALL ON FUNCTION public.current_staff_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_nurse() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_staff_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_nurse() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Immutable Audit Triggers (inventory & dose_logs)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_actor_name TEXT := 'system';
  v_actor_role TEXT := 'system';
  v_record_id TEXT;
  v_old_data JSONB;
  v_new_data JSONB;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    SELECT s.full_name, s.role
      INTO v_actor_name, v_actor_role
    FROM public.staff s
    WHERE s.id = v_actor_id
    LIMIT 1;

    v_actor_name := COALESCE(v_actor_name, 'unknown');
    v_actor_role := COALESCE(v_actor_role, 'unknown');
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_record_id := OLD.id;
    v_old_data := to_jsonb(OLD);
    v_new_data := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    v_record_id := NEW.id;
    v_old_data := to_jsonb(OLD);
    v_new_data := to_jsonb(NEW);
  ELSE
    v_record_id := NEW.id;
    v_old_data := NULL;
    v_new_data := to_jsonb(NEW);
  END IF;

  INSERT INTO public.audit_logs (
    table_name,
    operation,
    record_id,
    actor_id,
    actor_name,
    actor_role,
    old_data,
    new_data
  ) VALUES (
    TG_TABLE_NAME,
    TG_OP,
    v_record_id,
    v_actor_id,
    v_actor_name,
    v_actor_role,
    v_old_data,
    v_new_data
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable and cannot be updated or deleted.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.record_audit_log() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_audit_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_inventory ON public.inventory;
CREATE TRIGGER trg_audit_inventory
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.record_audit_log();

DROP TRIGGER IF EXISTS trg_audit_dose_logs ON public.dose_logs;
CREATE TRIGGER trg_audit_dose_logs
  AFTER INSERT OR UPDATE OR DELETE ON public.dose_logs
  FOR EACH ROW EXECUTE FUNCTION public.record_audit_log();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- ----------------------------------------------------------------------------
-- 4. Atomic Transactional RPC Functions
-- ----------------------------------------------------------------------------

-- Records a dose (administered, skipped, or refused) and decrements stock inside
-- ONE PostgreSQL transaction. Prevents duplicate occurrence_id rows and negative
-- stock, requires a reason for skipped/refused, and skips stock decrement for them.
CREATE OR REPLACE FUNCTION public.administer_dose(
  p_prescription_id TEXT,
  p_local_date DATE,
  p_scheduled_time TEXT,
  p_status TEXT DEFAULT 'administered',
  p_reason TEXT DEFAULT NULL
)
RETURNS public.dose_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_staff public.staff%ROWTYPE;
  v_rx public.prescriptions%ROWTYPE;
  v_resident public.residents%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
  v_reason TEXT;
  v_occurrence_id TEXT;
  v_today_ist DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_scheduled_at TIMESTAMPTZ;
  v_now TIMESTAMPTZ := now();
  v_qty NUMERIC(10, 2);
  v_log public.dose_logs%ROWTYPE;
BEGIN
  -- 1. Authentication & role check (separation of duties: nurses record doses).
  --    To allow admins to record doses as well, change <> 'nurse' to NOT IN ('nurse', 'admin').
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_staff
  FROM public.staff
  WHERE id = v_caller_id AND active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active staff account not found.' USING ERRCODE = '42501';
  END IF;

  IF v_staff.role <> 'nurse' THEN
    RAISE EXCEPTION 'Only nurses are allowed to record doses.' USING ERRCODE = '42501';
  END IF;

  -- 2. Input validation
  IF p_status NOT IN ('administered', 'skipped', 'refused') THEN
    RAISE EXCEPTION 'Invalid dose status: %.', p_status USING ERRCODE = '22023';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF p_status IN ('skipped', 'refused') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required for a skipped or refused dose.' USING ERRCODE = '22023';
  END IF;

  IF p_scheduled_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Scheduled time must be in HH:mm 24-hour format.' USING ERRCODE = '22023';
  END IF;

  IF p_local_date > v_today_ist THEN
    RAISE EXCEPTION 'A dose scheduled for a future date cannot be recorded.' USING ERRCODE = '22023';
  END IF;

  -- 3. Verify prescription & resident
  SELECT * INTO v_rx
  FROM public.prescriptions
  WHERE id = p_prescription_id AND active = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active prescription not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_resident
  FROM public.residents
  WHERE id = v_rx.resident_id AND status = 'active'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resident is not active.' USING ERRCODE = 'P0002';
  END IF;

  IF p_local_date < v_rx.start_date OR (v_rx.end_date IS NOT NULL AND p_local_date > v_rx.end_date) THEN
    RAISE EXCEPTION 'This date is outside the prescription''s date range.' USING ERRCODE = '22023';
  END IF;

  IF NOT (p_scheduled_time = ANY(v_rx.scheduled_times)) THEN
    RAISE EXCEPTION 'This time is not on the prescription''s schedule.' USING ERRCODE = '22023';
  END IF;

  -- 4. Duplicate check using deterministic occurrence_id
  v_occurrence_id := v_rx.id || '|' || to_char(p_local_date, 'YYYY-MM-DD') || '|' || p_scheduled_time;

  IF EXISTS (SELECT 1 FROM public.dose_logs WHERE occurrence_id = v_occurrence_id) THEN
    RAISE EXCEPTION 'This scheduled dose has already been recorded.' USING ERRCODE = '23505';
  END IF;

  -- 5. Lock inventory row for this medication so concurrent clicks cannot race
  SELECT * INTO v_inv
  FROM public.inventory
  WHERE medication_id = v_rx.medication_id
  FOR UPDATE;

  IF NOT FOUND OR v_inv.unit <> v_rx.dose_unit THEN
    RAISE EXCEPTION 'Matching inventory or stock unit not found.' USING ERRCODE = 'P0002';
  END IF;

  -- 6. Decrement stock ONLY when administered
  IF p_status = 'administered' THEN
    IF v_inv.blister_pack_remaining < v_rx.dose_quantity THEN
      RAISE EXCEPTION 'Insufficient stock. Dose was not recorded.' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.inventory
    SET blister_pack_remaining = blister_pack_remaining - v_rx.dose_quantity,
        updated_at = v_now
    WHERE id = v_inv.id;

    v_qty := v_rx.dose_quantity;
  ELSE
    v_qty := 0;
  END IF;

  -- 7. Insert immutable dose log (triggers audit_logs automatically)
  v_scheduled_at := (to_char(p_local_date, 'YYYY-MM-DD') || 'T' || p_scheduled_time || ':00+05:30')::timestamptz;

  INSERT INTO public.dose_logs (
    occurrence_id,
    prescription_id,
    resident_id,
    medication_id,
    status,
    local_date,
    scheduled_time,
    scheduled_at,
    actual_timestamp,
    quantity_recorded,
    unit,
    staff_id,
    staff_name,
    reason
  ) VALUES (
    v_occurrence_id,
    v_rx.id,
    v_resident.id,
    v_rx.medication_id,
    p_status,
    p_local_date,
    p_scheduled_time,
    v_scheduled_at,
    v_now,
    v_qty,
    v_rx.dose_unit,
    v_staff.id,
    v_staff.full_name,
    v_reason
  )
  RETURNING * INTO v_log;

  RETURN v_log;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'This scheduled dose has already been recorded.' USING ERRCODE = '23505';
END;
$$;

-- Admin-only atomic stock adjustment with ledger row
CREATE OR REPLACE FUNCTION public.adjust_inventory(
  p_inventory_id TEXT,
  p_quantity_change NUMERIC,
  p_reason TEXT
)
RETURNS public.inventory
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_staff public.staff%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_after NUMERIC(12, 2);
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_staff FROM public.staff WHERE id = v_caller_id AND active = true;
  IF NOT FOUND OR v_staff.role <> 'admin' THEN
    RAISE EXCEPTION 'Only an Admin / Doctor can adjust inventory.' USING ERRCODE = '42501';
  END IF;

  IF p_quantity_change IS NULL OR p_quantity_change = 0 OR v_reason IS NULL THEN
    RAISE EXCEPTION 'Enter a non-zero stock change and a reason.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inv FROM public.inventory WHERE id = p_inventory_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item not found.' USING ERRCODE = 'P0002';
  END IF;

  v_after := v_inv.blister_pack_remaining + p_quantity_change;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Stock cannot become negative.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.inventory
  SET blister_pack_remaining = v_after,
      updated_at = v_now
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  INSERT INTO public.stock_adjustments (
    inventory_id,
    quantity_change,
    quantity_after,
    reason,
    staff_id,
    staff_name,
    timestamp
  ) VALUES (
    v_inv.id,
    p_quantity_change,
    v_after,
    v_reason,
    v_staff.id,
    v_staff.full_name,
    v_now
  );

  RETURN v_inv;
END;
$$;

-- Admin-only atomic edit of prescription, medication details, and optional stock count
CREATE OR REPLACE FUNCTION public.update_prescription_bundle(
  p_prescription_id TEXT,
  p_name TEXT,
  p_strength TEXT,
  p_dose_quantity NUMERIC,
  p_packaging_image_url TEXT,
  p_remaining_quantity NUMERIC DEFAULT NULL,
  p_stock_reason TEXT DEFAULT NULL
)
RETURNS public.prescriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_staff public.staff%ROWTYPE;
  v_rx public.prescriptions%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
  v_name TEXT := btrim(COALESCE(p_name, ''));
  v_strength TEXT := btrim(COALESCE(p_strength, ''));
  v_image_url TEXT := NULLIF(btrim(COALESCE(p_packaging_image_url, '')), '');
  v_reason TEXT := NULLIF(btrim(COALESCE(p_stock_reason, '')), '');
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_staff FROM public.staff WHERE id = v_caller_id AND active = true;
  IF NOT FOUND OR v_staff.role <> 'admin' THEN
    RAISE EXCEPTION 'Only an Admin / Doctor can edit prescriptions and stock.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_name) NOT BETWEEN 1 AND 80 OR char_length(v_strength) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'Enter a medicine name (up to 80 characters) and a strength (up to 40).' USING ERRCODE = '22023';
  END IF;

  IF p_dose_quantity IS NULL OR p_dose_quantity <= 0 OR p_dose_quantity > 20 THEN
    RAISE EXCEPTION 'Dose quantity must be greater than zero and at most 20.' USING ERRCODE = '22023';
  END IF;

  IF v_image_url IS NOT NULL AND v_image_url !~ '^https?://' THEN
    RAISE EXCEPTION 'Use an http or https image link.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rx FROM public.prescriptions WHERE id = p_prescription_id AND active = true FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active prescription not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_inv FROM public.inventory WHERE medication_id = v_rx.medication_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory record not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.medications
  SET name = v_name,
      strength = v_strength,
      packaging_image_url = v_image_url
  WHERE id = v_rx.medication_id;

  UPDATE public.prescriptions
  SET dose_quantity = p_dose_quantity
  WHERE id = v_rx.id
  RETURNING * INTO v_rx;

  IF p_remaining_quantity IS NOT NULL AND p_remaining_quantity <> v_inv.blister_pack_remaining THEN
    IF p_remaining_quantity < 0 OR p_remaining_quantity <> trunc(p_remaining_quantity) THEN
      RAISE EXCEPTION 'Remaining stock must be a whole number, zero or more.' USING ERRCODE = '22023';
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'A reason is required to change the stock count.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.stock_adjustments (
      inventory_id,
      quantity_change,
      quantity_after,
      reason,
      staff_id,
      staff_name,
      timestamp
    ) VALUES (
      v_inv.id,
      p_remaining_quantity - v_inv.blister_pack_remaining,
      p_remaining_quantity,
      v_reason,
      v_staff.id,
      v_staff.full_name,
      v_now
    );

    UPDATE public.inventory
    SET blister_pack_remaining = p_remaining_quantity,
        updated_at = v_now
    WHERE id = v_inv.id;
  END IF;

  RETURN v_rx;
END;
$$;

-- Admin-only atomic soft discharge (keeps every dose record)
CREATE OR REPLACE FUNCTION public.discharge_resident(p_resident_id TEXT)
RETURNS public.residents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_staff public.staff%ROWTYPE;
  v_resident public.residents%ROWTYPE;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_staff FROM public.staff WHERE id = v_caller_id AND active = true;
  IF NOT FOUND OR v_staff.role <> 'admin' THEN
    RAISE EXCEPTION 'Only an Admin / Doctor can discharge a resident.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.residents
  SET status = 'discharged',
      discharged_at = v_now
  WHERE id = p_resident_id AND status = 'active'
  RETURNING * INTO v_resident;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active resident not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.prescriptions
  SET active = false
  WHERE resident_id = p_resident_id AND active = true;

  RETURN v_resident;
END;
$$;

REVOKE ALL ON FUNCTION public.administer_dose(TEXT, DATE, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_inventory(TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_prescription_bundle(TEXT, TEXT, TEXT, NUMERIC, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.discharge_resident(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.administer_dose(TEXT, DATE, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_inventory(TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_prescription_bundle(TEXT, TEXT, TEXT, NUMERIC, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.discharge_resident(TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) Policies & Grants
-- ----------------------------------------------------------------------------

ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.residents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dose_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- staff: self-read or admin full control
DROP POLICY IF EXISTS staff_select_self_or_admin ON public.staff;
CREATE POLICY staff_select_self_or_admin ON public.staff
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS staff_admin_insert ON public.staff;
CREATE POLICY staff_admin_insert ON public.staff
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS staff_admin_update ON public.staff;
CREATE POLICY staff_admin_update ON public.staff
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- residents: all active staff can read; only admin can admit/update (no deletes)
DROP POLICY IF EXISTS residents_select_staff ON public.residents;
CREATE POLICY residents_select_staff ON public.residents
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS residents_admin_insert ON public.residents;
CREATE POLICY residents_admin_insert ON public.residents
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS residents_admin_update ON public.residents;
CREATE POLICY residents_admin_update ON public.residents
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- medications: all active staff can read; only admin can add/edit
DROP POLICY IF EXISTS medications_select_staff ON public.medications;
CREATE POLICY medications_select_staff ON public.medications
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS medications_admin_insert ON public.medications;
CREATE POLICY medications_admin_insert ON public.medications
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS medications_admin_update ON public.medications;
CREATE POLICY medications_admin_update ON public.medications
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- prescriptions: all active staff can read; only admin can create/update
DROP POLICY IF EXISTS prescriptions_select_staff ON public.prescriptions;
CREATE POLICY prescriptions_select_staff ON public.prescriptions
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS prescriptions_admin_insert ON public.prescriptions;
CREATE POLICY prescriptions_admin_insert ON public.prescriptions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS prescriptions_admin_update ON public.prescriptions;
CREATE POLICY prescriptions_admin_update ON public.prescriptions
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- inventory: all active staff can read; only admin can directly insert/update.
-- Nurses decrement stock exclusively via the atomic administer_dose() RPC.
DROP POLICY IF EXISTS inventory_select_staff ON public.inventory;
CREATE POLICY inventory_select_staff ON public.inventory
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS inventory_admin_insert ON public.inventory;
CREATE POLICY inventory_admin_insert ON public.inventory
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS inventory_admin_update ON public.inventory;
CREATE POLICY inventory_admin_update ON public.inventory
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- dose_logs: all active staff can read. Direct INSERT/UPDATE/DELETE blocked;
-- writes MUST go through public.administer_dose() for atomic stock accounting.
DROP POLICY IF EXISTS dose_logs_select_staff ON public.dose_logs;
CREATE POLICY dose_logs_select_staff ON public.dose_logs
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

-- stock_adjustments: all active staff can read; admin can insert own entries only
DROP POLICY IF EXISTS stock_adjustments_select_staff ON public.stock_adjustments;
CREATE POLICY stock_adjustments_select_staff ON public.stock_adjustments
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS stock_adjustments_admin_insert ON public.stock_adjustments;
CREATE POLICY stock_adjustments_admin_insert ON public.stock_adjustments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() AND staff_id = auth.uid());

-- audit_logs: admin read-only; no client INSERT, UPDATE, or DELETE allowed
DROP POLICY IF EXISTS audit_logs_select_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Explicit table-level privilege grants & hardening (belt-and-suspenders alongside RLS).
-- Note: Newer Supabase projects may not auto-grant table privileges to `authenticated`,
-- so we grant the exact minimum rights and let RLS enforce row/role access.
GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, INSERT, UPDATE ON
  public.staff,
  public.residents,
  public.medications,
  public.prescriptions,
  public.inventory
TO authenticated;

GRANT SELECT, INSERT ON public.stock_adjustments TO authenticated;

REVOKE ALL ON public.dose_logs FROM anon, authenticated;
GRANT SELECT ON public.dose_logs TO authenticated;

REVOKE ALL ON public.audit_logs FROM anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

REVOKE DELETE, TRUNCATE ON
  public.staff,
  public.residents,
  public.medications,
  public.prescriptions,
  public.inventory,
  public.stock_adjustments
FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Supabase Realtime Publication (Live Multi-Device Sync)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'residents',
    'medications',
    'prescriptions',
    'inventory',
    'dose_logs',
    'stock_adjustments'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      EXCEPTION
        WHEN duplicate_object THEN
          NULL;
      END;
    END LOOP;
  END IF;
END $$;
