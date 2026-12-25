-- ============================================================================
-- Spoorthy Care — Fictional Demo Seed Data (safe to run multiple times)
-- ============================================================================
-- Run this in: Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- Note: Create your Nurse & Admin accounts in Authentication -> Users first,
-- then add them to public.staff (example at the bottom of this file).
-- ============================================================================

INSERT INTO public.medications (id, name, strength, form, pill_look, instructions)
VALUES
  ('med-001', 'Amlodipine',   '5 mg',   'tablet', 'round-white',  'Follow the verified prescription.'),
  ('med-002', 'Telmisartan',  '40 mg',  'tablet', 'capsule-blue', 'Follow the verified prescription.'),
  ('med-003', 'Metformin',    '500 mg', 'tablet', 'oval-peach',   'Follow the verified prescription.'),
  ('med-004', 'Paracetamol',  '500 mg', 'tablet', 'oval-white',   'Follow the verified prescription.'),
  ('med-005', 'Atorvastatin', '10 mg',  'tablet', 'round-peach',  'Follow the verified prescription.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.residents (id, name, age, gender, medical_condition, floor, room_number, status, created_at)
VALUES
  ('res-001', 'Ramachandra Iyer',  78, 'male',   'Hypertension',                      'Ground', '101', 'active', '2026-09-01T03:30:00Z'),
  ('res-002', 'Lakshmi Devi',      74, 'female', 'Hypertension',                      'Ground', '102', 'active', '2026-09-01T03:30:00Z'),
  ('res-003', 'Venkatesh Gowda',   81, 'male',   'Type 2 diabetes',                   '1',      '201', 'active', '2026-09-01T03:30:00Z'),
  ('res-004', 'Savitramma Hegde',  69, 'female', 'Osteoarthritis',                    '1',      '202', 'active', '2026-09-01T03:30:00Z'),
  ('res-005', 'Krishnamurthy Rao', 84, 'male',   'Hypertension and high cholesterol', '1',      '203', 'active', '2026-09-01T03:30:00Z'),
  ('res-006', 'Sharada Bhat',      80, 'female', 'High cholesterol',                  '2',      '301', 'active', '2026-09-01T03:30:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.prescriptions (id, resident_id, medication_id, dose_quantity, dose_unit, scheduled_times, start_date, active)
VALUES
  ('rx-001', 'res-001', 'med-001', 1, 'tablet', ARRAY['08:00'],          '2026-09-01', true),
  ('rx-002', 'res-002', 'med-002', 1, 'tablet', ARRAY['08:00'],          '2026-09-01', true),
  ('rx-003', 'res-003', 'med-003', 1, 'tablet', ARRAY['08:00', '20:00'], '2026-09-01', true),
  ('rx-004', 'res-004', 'med-004', 1, 'tablet', ARRAY['09:00'],          '2026-09-01', true),
  ('rx-005', 'res-005', 'med-001', 1, 'tablet', ARRAY['08:00'],          '2026-09-01', true),
  ('rx-006', 'res-005', 'med-005', 1, 'tablet', ARRAY['21:00'],          '2026-09-01', true),
  ('rx-007', 'res-006', 'med-005', 1, 'tablet', ARRAY['21:00'],          '2026-09-01', true)
ON CONFLICT (id) DO NOTHING;

-- Stock counts (Telmisartan is intentionally low at 4 so the low-stock alert shows up!)
INSERT INTO public.inventory (id, medication_id, initial_quantity, pack_size, blister_pack_remaining, low_stock_threshold, unit)
VALUES
  ('inv-001', 'med-001', 260, 10, 260, 40, 'tablet'),
  ('inv-002', 'med-002', 4,   10, 4,   5,  'tablet'),
  ('inv-003', 'med-003', 350, 10, 350, 60, 'tablet'),
  ('inv-004', 'med-004', 190, 10, 190, 30, 'tablet'),
  ('inv-005', 'med-005', 280, 10, 280, 40, 'tablet')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- AFTER creating users in Authentication -> Users, uncomment & replace UUIDs:
--
-- INSERT INTO public.staff (id, staff_code, full_name, role, active)
-- VALUES
--   ('PASTE-NURSE-USER-UUID', 'NUR-001', 'Anita Rao',      'nurse', true),
--   ('PASTE-ADMIN-USER-UUID', 'ADM-001', 'Dr. Suresh Nair', 'admin', true)
-- ON CONFLICT (id) DO NOTHING;
-- ============================================================================
