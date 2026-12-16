-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0005: Flexible Shift Editing, Weekly Weekend Payroll,
--   Direct Advance Settlements, Overpayment->Advance Auto-Conversion,
--   and Permanent Employee Deletion with Full History Archive
-- ============================================================================

-- 1. Allow flexible shift adjustments (0 = Absent, 0.5, 1, 1.5, 2, 2.5, 3, or custom 0..10)
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  SELECT conname INTO v_con_name
  FROM pg_constraint
  WHERE conrelid = 'public.employee_attendance'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%shift_multiplier%';
  IF v_con_name IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.employee_attendance DROP CONSTRAINT ' || quote_ident(v_con_name);
  END IF;
END $$;

ALTER TABLE public.employee_attendance
  ADD CONSTRAINT chk_employee_attendance_shift_range
  CHECK (shift_multiplier >= 0 AND shift_multiplier <= 10);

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
    RAISE EXCEPTION 'Unauthorized to mark or adjust employee attendance';
  END IF;

  IF p_shift_multiplier < 0 OR p_shift_multiplier > 10 THEN
    RAISE EXCEPTION 'Invalid shift multiplier (%). Must be between 0 and 10', p_shift_multiplier;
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
    v_daily_rate := ROUND(v_base_rate / 30.0, 2);
  END IF;

  v_earned := ROUND(v_daily_rate * p_shift_multiplier, 2);
  v_month := TO_CHAR(p_attendance_date, 'YYYY-MM');

  INSERT INTO public.employee_attendance (
    employee_id, attendance_date, salary_month, shift_multiplier,
    daily_rate_snapshot, earned_amount, project_id, notes, marked_by
  ) VALUES (
    p_employee_id, p_attendance_date, v_month, p_shift_multiplier,
    v_daily_rate, v_earned, p_project_id, NULLIF(TRIM(p_notes), ''), auth.uid()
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

-- Allow approved deletion requests to clear target_employee_id after archiving
ALTER TABLE public.employee_requests DROP CONSTRAINT IF EXISTS chk_deletion_target;
ALTER TABLE public.employee_requests
  ADD CONSTRAINT chk_deletion_target CHECK (
    (request_type = 'deletion' AND (target_employee_id IS NOT NULL OR status = 'approved'))
    OR request_type = 'addition'
  );

-- 2. Weekly Payroll & Overpayment-to-Advance Columns on salary_payments
ALTER TABLE public.salary_payments
  ADD COLUMN IF NOT EXISTS pay_period_type TEXT NOT NULL DEFAULT 'weekly'
    CHECK (pay_period_type IN ('weekly', 'monthly', 'custom')),
  ADD COLUMN IF NOT EXISTS period_start DATE,
  ADD COLUMN IF NOT EXISTS period_end DATE,
  ADD COLUMN IF NOT EXISTS expected_salary NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (expected_salary >= 0),
  ADD COLUMN IF NOT EXISTS overpaid_to_advance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (overpaid_to_advance >= 0);

-- 3. Direct Advance Repayments / Full Settlement Table
CREATE TABLE IF NOT EXISTS public.salary_advance_repayments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  repayment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  reference_number TEXT,
  remarks TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_salary_advance_repayments_emp
  ON public.salary_advance_repayments(employee_id, repayment_date DESC);

ALTER TABLE public.salary_advance_repayments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS salary_advance_repayments_select ON public.salary_advance_repayments;
CREATE POLICY salary_advance_repayments_select ON public.salary_advance_repayments
  FOR SELECT USING (public.is_owner() OR public.has_manager_permission('can_view_salaries'));

DROP POLICY IF EXISTS salary_advance_repayments_write ON public.salary_advance_repayments;
CREATE POLICY salary_advance_repayments_write ON public.salary_advance_repayments
  FOR ALL USING (public.is_owner() OR public.has_manager_permission('can_manage_salaries'))
  WITH CHECK (public.is_owner() OR public.has_manager_permission('can_manage_salaries'));

-- 4. Settle / Repay Advance Directly RPC (partial or full settlement in future)
CREATE OR REPLACE FUNCTION public.settle_employee_advance(
  p_employee_id UUID,
  p_amount NUMERIC,
  p_repayment_date DATE DEFAULT CURRENT_DATE,
  p_payment_method TEXT DEFAULT 'cash',
  p_reference_number TEXT DEFAULT NULL,
  p_remarks TEXT DEFAULT NULL
)
RETURNS public.salary_advance_repayments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_remaining NUMERIC(14, 2);
  v_adv RECORD;
  v_take NUMERIC(14, 2);
  v_inserted public.salary_advance_repayments%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to settle employee advances';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Settlement amount must be greater than 0';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  v_remaining := p_amount;
  FOR v_adv IN
    SELECT id, remaining_amount
    FROM public.salary_advances
    WHERE employee_id = p_employee_id AND remaining_amount > 0
    ORDER BY advance_date ASC, created_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_take := LEAST(v_adv.remaining_amount, v_remaining);
    UPDATE public.salary_advances
    SET remaining_amount = remaining_amount - v_take
    WHERE id = v_adv.id;
    v_remaining := v_remaining - v_take;
  END LOOP;

  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'Settlement amount (%) exceeds open advance balance', p_amount;
  END IF;

  INSERT INTO public.salary_advance_repayments (
    employee_id, amount, repayment_date, payment_method, reference_number, remarks, created_by
  ) VALUES (
    p_employee_id, p_amount, p_repayment_date, p_payment_method, p_reference_number,
    COALESCE(NULLIF(TRIM(p_remarks), ''), 'Direct advance settlement'), auth.uid()
  ) RETURNING * INTO v_inserted;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE WHEN public.is_owner() THEN 'owner' ELSE 'manager' END,
    'salary_advance_settled',
    'salary_advance_repayment',
    v_inserted.id,
    jsonb_build_object('employee_id', p_employee_id, 'employee_name', v_emp.full_name, 'amount', p_amount)
  );

  RETURN v_inserted;
END;
$$;

-- 5. Updated record_salary_payment RPC supporting Weekly Payouts + Overpayment -> Auto-Advance
CREATE OR REPLACE FUNCTION public.record_salary_payment(
  p_employee_id UUID,
  p_salary_month TEXT,
  p_amount NUMERIC,
  p_advance_deducted NUMERIC DEFAULT 0,
  p_additional_deductions NUMERIC DEFAULT 0,
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_payment_method TEXT DEFAULT 'bank_transfer',
  p_reference_number TEXT DEFAULT NULL,
  p_remarks TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_pay_period_type TEXT DEFAULT 'weekly',
  p_period_start DATE DEFAULT NULL,
  p_period_end DATE DEFAULT NULL,
  p_expected_salary NUMERIC DEFAULT NULL
)
RETURNS public.salary_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_existing public.salary_payments%ROWTYPE;
  v_inserted public.salary_payments%ROWTYPE;
  v_key TEXT;
  v_expected NUMERIC(14, 2);
  v_adv_ded NUMERIC(14, 2);
  v_add_ded NUMERIC(14, 2);
  v_cash_paid NUMERIC(14, 2);
  v_net_payable NUMERIC(14, 2);
  v_overpaid NUMERIC(14, 2) := 0;
  v_salary_settled NUMERIC(14, 2);
  v_remaining_to_deduct NUMERIC(14, 2);
  v_adv RECORD;
  v_take NUMERIC(14, 2);
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to record salary payments';
  END IF;

  v_key := COALESCE(NULLIF(p_idempotency_key, ''), gen_random_uuid()::TEXT);

  SELECT * INTO v_existing FROM public.salary_payments WHERE idempotency_key = v_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active employee record not found';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  v_adv_ded := COALESCE(p_advance_deducted, 0);
  v_add_ded := COALESCE(p_additional_deductions, 0);
  v_cash_paid := p_amount;
  v_expected := COALESCE(p_expected_salary, p_amount + v_adv_ded + v_add_ded);

  -- Prevent duplicate full monthly payout only when paying on a monthly cycle
  IF p_pay_period_type = 'monthly' AND v_emp.salary_type = 'monthly' THEN
    IF EXISTS (
      SELECT 1 FROM public.salary_payments
      WHERE employee_id = p_employee_id
        AND salary_month = p_salary_month
        AND pay_period_type = 'monthly'
    ) THEN
      RAISE EXCEPTION 'Duplicate salary payment blocked: monthly salary for % already paid in %',
        v_emp.full_name, p_salary_month;
    END IF;
  END IF;

  -- Deduct open salary advances FIFO if retaken from this payout
  v_remaining_to_deduct := v_adv_ded;
  IF v_remaining_to_deduct > 0 THEN
    FOR v_adv IN
      SELECT id, remaining_amount
      FROM public.salary_advances
      WHERE employee_id = p_employee_id AND remaining_amount > 0
      ORDER BY advance_date ASC, created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining_to_deduct <= 0;
      v_take := LEAST(v_adv.remaining_amount, v_remaining_to_deduct);
      UPDATE public.salary_advances
      SET remaining_amount = remaining_amount - v_take
      WHERE id = v_adv.id;
      v_remaining_to_deduct := v_remaining_to_deduct - v_take;
    END LOOP;

    IF v_remaining_to_deduct > 0 THEN
      RAISE EXCEPTION 'Advance deduction (%) exceeds employee open advance balance', v_adv_ded;
    END IF;
  END IF;

  -- Calculate overpayment -> automatically convert extra cash paid into an Employee Advance
  v_net_payable := GREATEST(0, v_expected - v_adv_ded - v_add_ded);
  IF p_expected_salary IS NOT NULL AND v_cash_paid > v_net_payable THEN
    v_overpaid := ROUND(v_cash_paid - v_net_payable, 2);
    v_salary_settled := v_expected;
  ELSE
    v_overpaid := 0;
    v_salary_settled := ROUND(v_cash_paid + v_adv_ded + v_add_ded, 2);
  END IF;

  INSERT INTO public.salary_payments (
    employee_id, salary_month, amount, advance_deducted, additional_deductions,
    net_paid, payment_date, payment_method, reference_number, idempotency_key,
    remarks, created_by, pay_period_type, period_start, period_end,
    expected_salary, overpaid_to_advance
  ) VALUES (
    p_employee_id, p_salary_month, v_salary_settled, v_adv_ded, v_add_ded,
    v_cash_paid, p_payment_date, p_payment_method, p_reference_number, v_key,
    p_remarks, auth.uid(), COALESCE(p_pay_period_type, 'weekly'),
    p_period_start, p_period_end, v_expected, v_overpaid
  ) RETURNING * INTO v_inserted;

  -- Auto-create an employee advance record for any extra paid above salary
  IF v_overpaid > 0 THEN
    INSERT INTO public.salary_advances (
      employee_id, amount, remaining_amount, advance_date, payment_method, reference_number, remarks, created_by
    ) VALUES (
      p_employee_id,
      v_overpaid,
      v_overpaid,
      p_payment_date,
      p_payment_method,
      p_reference_number,
      'Auto-advance from salary overpayment (' ||
        COALESCE(TO_CHAR(p_period_start, 'DD Mon') || ' - ' || TO_CHAR(p_period_end, 'DD Mon'), p_salary_month) || ')',
      auth.uid()
    );
  END IF;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE WHEN public.is_owner() THEN 'owner' ELSE 'manager' END,
    'salary_payment_recorded',
    'salary_payment',
    v_inserted.id,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'employee_name', v_emp.full_name,
      'salary_month', p_salary_month,
      'pay_period_type', p_pay_period_type,
      'cash_paid', v_cash_paid,
      'salary_settled', v_salary_settled,
      'overpaid_to_advance', v_overpaid
    )
  );

  RETURN v_inserted;
END;
$$;

-- 6. Deleted Employees Archive Table + Permanent Delete RPC
CREATE TABLE IF NOT EXISTS public.deleted_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_employee_id UUID NOT NULL,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT,
  designation TEXT NOT NULL,
  joining_date DATE NOT NULL,
  employment_type TEXT NOT NULL,
  salary_type TEXT NOT NULL,
  salary_amount NUMERIC(14, 2) NOT NULL,
  notes TEXT,
  deletion_reason TEXT,
  total_shifts_worked NUMERIC(10, 2) NOT NULL DEFAULT 0,
  total_salary_paid NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_advances_taken NUMERIC(14, 2) NOT NULL DEFAULT 0,
  outstanding_advance_at_deletion NUMERIC(14, 2) NOT NULL DEFAULT 0,
  attendance_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  salary_payments_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  salary_advances_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  salary_deductions_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  projects_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deleted_employees_deleted_at
  ON public.deleted_employees(deleted_at DESC);

ALTER TABLE public.deleted_employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deleted_employees_owner_only ON public.deleted_employees;
CREATE POLICY deleted_employees_owner_only ON public.deleted_employees
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE OR REPLACE FUNCTION public.permanently_delete_employee(
  p_employee_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.deleted_employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_archive public.deleted_employees%ROWTYPE;
  v_shifts NUMERIC(10, 2) := 0;
  v_paid NUMERIC(14, 2) := 0;
  v_adv_total NUMERIC(14, 2) := 0;
  v_adv_open NUMERIC(14, 2) := 0;
  v_att_json JSONB;
  v_pay_json JSONB;
  v_adv_json JSONB;
  v_ded_json JSONB;
  v_proj_json JSONB;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can permanently delete employees';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  SELECT COALESCE(SUM(shift_multiplier), 0),
         COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.attendance_date DESC), '[]'::jsonb)
  INTO v_shifts, v_att_json
  FROM public.employee_attendance a
  WHERE a.employee_id = p_employee_id;

  SELECT COALESCE(SUM(net_paid), 0),
         COALESCE(jsonb_agg(to_jsonb(sp) ORDER BY sp.payment_date DESC), '[]'::jsonb)
  INTO v_paid, v_pay_json
  FROM public.salary_payments sp
  WHERE sp.employee_id = p_employee_id;

  SELECT COALESCE(SUM(amount), 0),
         COALESCE(SUM(remaining_amount), 0),
         COALESCE(jsonb_agg(to_jsonb(sa) ORDER BY sa.advance_date DESC), '[]'::jsonb)
  INTO v_adv_total, v_adv_open, v_adv_json
  FROM public.salary_advances sa
  WHERE sa.employee_id = p_employee_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(sd) ORDER BY sd.deduction_date DESC), '[]'::jsonb)
  INTO v_ded_json
  FROM public.salary_deductions sd
  WHERE sd.employee_id = p_employee_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'project_id', pe.project_id,
        'order_code', pr.order_code,
        'project_name', pr.project_name,
        'current_status', pr.current_status,
        'role_on_project', pe.role_on_project,
        'assigned_at', pe.created_at
      )
      ORDER BY pe.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_proj_json
  FROM public.project_employees pe
  JOIN public.projects pr ON pr.id = pe.project_id
  WHERE pe.employee_id = p_employee_id;

  INSERT INTO public.deleted_employees (
    original_employee_id, employee_code, full_name, phone, address, designation,
    joining_date, employment_type, salary_type, salary_amount, notes, deletion_reason,
    total_shifts_worked, total_salary_paid, total_advances_taken, outstanding_advance_at_deletion,
    attendance_history, salary_payments_history, salary_advances_history,
    salary_deductions_history, projects_history, deleted_by
  ) VALUES (
    v_emp.id, v_emp.employee_code, v_emp.full_name, v_emp.phone, v_emp.address, v_emp.designation,
    v_emp.joining_date, v_emp.employment_type, v_emp.salary_type, v_emp.salary_amount, v_emp.notes,
    NULLIF(TRIM(p_reason), ''),
    v_shifts, v_paid, v_adv_total, v_adv_open,
    v_att_json, v_pay_json, v_adv_json, v_ded_json, v_proj_json, auth.uid()
  ) RETURNING * INTO v_archive;

  -- Preserve employee_requests audit row while clearing FK reference, then delete employee permanently
  UPDATE public.employee_requests SET target_employee_id = NULL WHERE target_employee_id = p_employee_id;

  DELETE FROM public.project_employees WHERE employee_id = p_employee_id;
  DELETE FROM public.employee_attendance WHERE employee_id = p_employee_id;
  DELETE FROM public.salary_payments WHERE employee_id = p_employee_id;
  DELETE FROM public.salary_advances WHERE employee_id = p_employee_id;
  DELETE FROM public.salary_deductions WHERE employee_id = p_employee_id;
  DELETE FROM public.salary_advance_repayments WHERE employee_id = p_employee_id;
  DELETE FROM public.employee_salary_settings WHERE employee_id = p_employee_id;
  DELETE FROM public.employees WHERE id = p_employee_id;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'employee_permanently_deleted',
    'deleted_employee',
    v_archive.id,
    jsonb_build_object(
      'employee_code', v_emp.employee_code,
      'full_name', v_emp.full_name,
      'reason', p_reason
    )
  );

  RETURN v_archive;
END;
$$;

-- Update review_employee_request so approved deletion requests also archive & delete permanently
CREATE OR REPLACE FUNCTION public.review_employee_request(
  p_request_id UUID,
  p_decision TEXT,
  p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.employee_requests%ROWTYPE;
  v_new_emp_id UUID;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can review employee requests';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision: %', p_decision;
  END IF;

  SELECT * INTO v_req
  FROM public.employee_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee request not found';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Request has already been %', v_req.status;
  END IF;

  IF p_decision = 'approved' THEN
    IF v_req.request_type = 'addition' THEN
      INSERT INTO public.employees (
        full_name, phone, designation, joining_date,
        employment_type, salary_type, salary_amount, status, notes, created_by
      ) VALUES (
        v_req.employee_name,
        COALESCE(v_req.phone, ''),
        COALESCE(v_req.designation, 'Staff'),
        COALESCE(v_req.joining_date, CURRENT_DATE),
        COALESCE(v_req.employment_type, 'full_time'),
        COALESCE(v_req.salary_type, 'monthly'),
        COALESCE(v_req.proposed_salary, 0),
        'active',
        v_req.additional_info,
        auth.uid()
      ) RETURNING id INTO v_new_emp_id;

      INSERT INTO public.employee_salary_settings (
        employee_id, salary_type, base_rate, effective_from, updated_by
      ) VALUES (
        v_new_emp_id,
        COALESCE(v_req.salary_type, 'monthly'),
        COALESCE(v_req.proposed_salary, 0),
        COALESCE(v_req.joining_date, CURRENT_DATE),
        auth.uid()
      );
    ELSIF v_req.request_type = 'deletion' AND v_req.target_employee_id IS NOT NULL THEN
      PERFORM public.permanently_delete_employee(
        v_req.target_employee_id,
        'Approved manager request: ' || v_req.reason
      );
    END IF;
  END IF;

  UPDATE public.employee_requests
  SET status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = NOW(),
      rejection_remarks = CASE WHEN p_decision = 'rejected' THEN p_remarks ELSE NULL END
  WHERE id = p_request_id;

  INSERT INTO public.notifications (
    recipient_id, recipient_role, title, message, category, related_entity_type, related_entity_id
  ) VALUES (
    v_req.requested_by,
    'manager',
    'Employee Request ' || INITCAP(p_decision),
    'Your ' || v_req.request_type || ' request for ' || v_req.employee_name || ' was ' || p_decision ||
      COALESCE(' (' || NULLIF(p_remarks, '') || ')', ''),
    'employee_request',
    'employee_request',
    p_request_id
  );

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'employee_request_' || p_decision,
    'employee_request',
    p_request_id,
    jsonb_build_object('employee_name', v_req.employee_name, 'request_type', v_req.request_type)
  );

  RETURN jsonb_build_object('status', p_decision, 'created_employee_id', v_new_emp_id);
END;
$$;
