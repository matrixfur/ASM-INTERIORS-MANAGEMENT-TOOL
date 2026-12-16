-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0004: Employee Shift-Based Attendance & Salary Synchronization
-- ============================================================================

-- 1. Add granular attendance permissions for Managers (restrictive defaults)
ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_view_attendance BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_mark_attendance BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Extend permission evaluator function
CREATE OR REPLACE FUNCTION public.has_manager_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF public.is_owner() THEN
    RETURN TRUE;
  END IF;

  IF NOT public.is_active_user() THEN
    RETURN FALSE;
  END IF;

  SELECT CASE p_perm
    WHEN 'can_view_employees' THEN mp.can_view_employees
    WHEN 'can_submit_employee_requests' THEN mp.can_submit_employee_requests
    WHEN 'can_view_salaries' THEN (mp.can_view_salaries OR mp.can_manage_salaries)
    WHEN 'can_manage_salaries' THEN mp.can_manage_salaries
    WHEN 'can_create_projects' THEN mp.can_create_projects
    WHEN 'can_edit_projects' THEN mp.can_edit_projects
    WHEN 'can_view_projects' THEN (mp.can_view_projects OR mp.can_create_projects OR mp.can_edit_projects)
    WHEN 'can_assign_employees' THEN mp.can_assign_employees
    WHEN 'can_access_reports' THEN mp.can_access_reports
    WHEN 'can_view_attendance' THEN (mp.can_view_attendance OR mp.can_mark_attendance)
    WHEN 'can_mark_attendance' THEN mp.can_mark_attendance
    ELSE FALSE
  END
  INTO v_allowed
  FROM public.manager_permissions mp
  WHERE mp.manager_id = auth.uid();

  RETURN COALESCE(v_allowed, FALSE);
END;
$$;

-- Allow managers with attendance permission to view active employees for roll-call
DROP POLICY IF EXISTS employees_select ON public.employees;
CREATE POLICY employees_select ON public.employees
  FOR SELECT USING (
    public.is_owner()
    OR (
      (
        public.has_manager_permission('can_view_employees')
        OR public.has_manager_permission('can_view_attendance')
        OR public.has_manager_permission('can_mark_attendance')
      )
      AND deleted_at IS NULL
    )
  );

-- 3. Employee Attendance Table (Shift options: 0 = Absent, 1, 1.5, 2, 2.5, 3)
CREATE TABLE IF NOT EXISTS public.employee_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  attendance_date DATE NOT NULL,
  salary_month TEXT NOT NULL CHECK (salary_month ~ '^\d{4}-\d{2}$'),
  shift_multiplier NUMERIC(4, 2) NOT NULL CHECK (shift_multiplier IN (0, 1, 1.5, 2, 2.5, 3)),
  daily_rate_snapshot NUMERIC(14, 2) NOT NULL CHECK (daily_rate_snapshot >= 0),
  earned_amount NUMERIC(14, 2) NOT NULL CHECK (earned_amount >= 0),
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  notes TEXT,
  marked_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_employee_attendance_date
  ON public.employee_attendance(attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_employee_attendance_emp_month
  ON public.employee_attendance(employee_id, salary_month);

DROP TRIGGER IF EXISTS trg_employee_attendance_updated_at ON public.employee_attendance;
CREATE TRIGGER trg_employee_attendance_updated_at
  BEFORE UPDATE ON public.employee_attendance
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS attendance_select ON public.employee_attendance;
CREATE POLICY attendance_select ON public.employee_attendance
  FOR SELECT USING (
    public.is_owner() OR public.has_manager_permission('can_view_attendance')
  );

DROP POLICY IF EXISTS attendance_write ON public.employee_attendance;
CREATE POLICY attendance_write ON public.employee_attendance
  FOR ALL USING (
    public.is_owner() OR public.has_manager_permission('can_mark_attendance')
  ) WITH CHECK (
    public.is_owner() OR public.has_manager_permission('can_mark_attendance')
  );

-- 4. Atomic RPC to mark/update shift attendance and compute earned salary
CREATE OR REPLACE FUNCTION public.upsert_employee_attendance(
  p_employee_id UUID,
  p_attendance_date DATE,
  p_shift_multiplier NUMERIC,
  p_project_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.employee_attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_setting public.employee_salary_settings%ROWTYPE;
  v_salary_type TEXT;
  v_base_rate NUMERIC(14, 2);
  v_daily_rate NUMERIC(14, 2);
  v_earned NUMERIC(14, 2);
  v_month TEXT;
  v_row public.employee_attendance%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_mark_attendance')) THEN
    RAISE EXCEPTION 'Unauthorized to mark employee attendance';
  END IF;

  IF p_shift_multiplier NOT IN (0, 1, 1.5, 2, 2.5, 3) THEN
    RAISE EXCEPTION 'Invalid shift multiplier (%). Allowed: 0, 1, 1.5, 2, 2.5, 3', p_shift_multiplier;
  END IF;

  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active employee record not found';
  END IF;

  SELECT * INTO v_setting
  FROM public.employee_salary_settings
  WHERE employee_id = p_employee_id;

  v_salary_type := COALESCE(v_setting.salary_type, v_emp.salary_type);
  v_base_rate := COALESCE(v_setting.base_rate, v_emp.salary_amount, 0);

  IF v_salary_type = 'daily' THEN
    v_daily_rate := v_base_rate;
  ELSE
    -- For monthly staff, derive daily equivalent (base / 30) so shift tracking stays proportional
    v_daily_rate := ROUND(v_base_rate / 30.0, 2);
  END IF;

  v_earned := ROUND(v_daily_rate * p_shift_multiplier, 2);
  v_month := TO_CHAR(p_attendance_date, 'YYYY-MM');

  INSERT INTO public.employee_attendance (
    employee_id,
    attendance_date,
    salary_month,
    shift_multiplier,
    daily_rate_snapshot,
    earned_amount,
    project_id,
    notes,
    marked_by
  ) VALUES (
    p_employee_id,
    p_attendance_date,
    v_month,
    p_shift_multiplier,
    v_daily_rate,
    v_earned,
    p_project_id,
    NULLIF(TRIM(p_notes), ''),
    auth.uid()
  )
  ON CONFLICT (employee_id, attendance_date)
  DO UPDATE SET
    salary_month = EXCLUDED.salary_month,
    shift_multiplier = EXCLUDED.shift_multiplier,
    daily_rate_snapshot = EXCLUDED.daily_rate_snapshot,
    earned_amount = EXCLUDED.earned_amount,
    project_id = EXCLUDED.project_id,
    notes = EXCLUDED.notes,
    marked_by = auth.uid(),
    updated_at = NOW()
  RETURNING * INTO v_row;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE WHEN public.is_owner() THEN 'owner' ELSE 'manager' END,
    'attendance_marked',
    'employee_attendance',
    v_row.id,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'employee_name', v_emp.full_name,
      'attendance_date', p_attendance_date,
      'shift_multiplier', p_shift_multiplier,
      'earned_amount', v_earned
    )
  );

  RETURN v_row;
END;
$$;

-- 5. Enable Supabase Realtime for attendance updates
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_attendance;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
