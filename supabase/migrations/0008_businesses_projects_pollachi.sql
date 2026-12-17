-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0008: Businesses Ledger (Purchases + Payments),
--   Interior Project Deadlines + Daily Progress Tracking,
--   and Attendance Branch Option ('main' / 'pollachi')
-- ============================================================================

-- 1. BUSINESSES: Purchase entries (increases balance to pay) & Payment Delete
CREATE OR REPLACE FUNCTION public.record_business_purchase(
  p_business_id UUID,
  p_purchase_date DATE,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.loans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business public.lenders%ROWTYPE;
  v_loan public.loans%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can record business purchases';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Purchase amount must be greater than 0';
  END IF;

  SELECT * INTO v_business
  FROM public.lenders
  WHERE id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  INSERT INTO public.loans (
    lender_id, principal_amount, interest_rate, disbursement_date, notes, created_by
  ) VALUES (
    p_business_id,
    p_amount,
    0,
    p_purchase_date,
    NULLIF(TRIM(p_notes), ''),
    auth.uid()
  )
  RETURNING * INTO v_loan;

  UPDATE public.lenders
  SET current_outstanding_balance = current_outstanding_balance + p_amount,
      updated_at = NOW()
  WHERE id = p_business_id;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'business_purchase_recorded',
    'loan',
    v_loan.id,
    jsonb_build_object(
      'business_id', p_business_id,
      'company_name', v_business.company_name,
      'amount', p_amount,
      'purchase_date', p_purchase_date,
      'notes', p_notes
    )
  );

  RETURN v_loan;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_business_purchase(
  p_loan_id UUID,
  p_purchase_date DATE,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.loans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.loans%ROWTYPE;
  v_diff NUMERIC(14, 2);
  v_updated public.loans%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can edit business purchases';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Purchase amount must be greater than 0';
  END IF;

  SELECT * INTO v_old FROM public.loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase record not found';
  END IF;

  v_diff := p_amount - v_old.principal_amount;

  UPDATE public.loans
  SET principal_amount = p_amount,
      disbursement_date = p_purchase_date,
      notes = NULLIF(TRIM(p_notes), '')
  WHERE id = p_loan_id
  RETURNING * INTO v_updated;

  UPDATE public.lenders
  SET current_outstanding_balance = GREATEST(0, current_outstanding_balance + v_diff),
      updated_at = NOW()
  WHERE id = v_old.lender_id;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_business_purchase(
  p_loan_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.loans%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can delete business purchases';
  END IF;

  SELECT * INTO v_old FROM public.loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase record not found';
  END IF;

  UPDATE public.lenders
  SET current_outstanding_balance = GREATEST(0, current_outstanding_balance - v_old.principal_amount),
      updated_at = NOW()
  WHERE id = v_old.lender_id;

  DELETE FROM public.loans WHERE id = p_loan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_business_payment(
  p_loan_payment_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lp public.loan_payments%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can delete business payments';
  END IF;

  SELECT * INTO v_lp FROM public.loan_payments WHERE id = p_loan_payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found';
  END IF;

  IF v_lp.linked_transaction_id IS NOT NULL THEN
    PERFORM public.delete_account_entry(v_lp.linked_transaction_id);
  ELSE
    IF v_lp.payment_type = 'principal' THEN
      UPDATE public.lenders
      SET current_outstanding_balance = current_outstanding_balance + v_lp.amount,
          updated_at = NOW()
      WHERE id = v_lp.lender_id;
    END IF;
    DELETE FROM public.loan_payments WHERE id = p_loan_payment_id;
  END IF;
END;
$$;

-- Keep update_lender_company balance synced with Opening + Purchases - Paid
CREATE OR REPLACE FUNCTION public.update_lender_company(
  p_lender_id UUID,
  p_company_name TEXT,
  p_owner_name TEXT,
  p_total_to_pay NUMERIC,
  p_phone TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.lenders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_purchases NUMERIC(14, 2);
  v_paid NUMERIC(14, 2);
  v_updated public.lenders%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can edit business companies';
  END IF;

  IF p_total_to_pay < 0 THEN
    RAISE EXCEPTION 'Opening balance cannot be negative';
  END IF;

  SELECT COALESCE(SUM(principal_amount), 0) INTO v_purchases
  FROM public.loans
  WHERE lender_id = p_lender_id;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
  FROM public.loan_payments
  WHERE lender_id = p_lender_id AND payment_type = 'principal';

  UPDATE public.lenders
  SET company_name = TRIM(p_company_name),
      contact_person = NULLIF(TRIM(p_owner_name), ''),
      opening_outstanding_balance = p_total_to_pay,
      current_outstanding_balance = GREATEST(0, p_total_to_pay + v_purchases - v_paid),
      phone = NULLIF(TRIM(p_phone), ''),
      notes = NULLIF(TRIM(p_notes), ''),
      updated_at = NOW()
  WHERE id = p_lender_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  UPDATE public.account_transactions tx
  SET description = v_updated.company_name || COALESCE(' • ' || NULLIF(TRIM(tx.notes), ''), '')
  WHERE tx.lender_id = p_lender_id AND tx.category_name = 'Lender Payment';

  RETURN v_updated;
END;
$$;

-- 2. PROJECT MANAGEMENT: Daily Progress Date, Progress %, and Deadline Tracking
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100);

ALTER TABLE public.project_updates
  ADD COLUMN IF NOT EXISTS progress_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS progress_percent INTEGER CHECK (progress_percent >= 0 AND progress_percent <= 100);

CREATE OR REPLACE FUNCTION public.update_project_status_with_log(
  p_project_id UUID,
  p_new_status TEXT,
  p_remarks TEXT DEFAULT NULL,
  p_attachment_urls JSONB DEFAULT '[]'::jsonb,
  p_progress_date DATE DEFAULT CURRENT_DATE,
  p_progress_percent INTEGER DEFAULT NULL,
  p_expected_completion_date DATE DEFAULT NULL
)
RETURNS public.project_updates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_proj public.projects%ROWTYPE;
  v_stage public.project_status_stages%ROWTYPE;
  v_update public.project_updates%ROWTYPE;
  v_actor_name TEXT;
  v_actor_role TEXT;
  v_effective_pct INTEGER;
BEGIN
  IF NOT (public.is_owner() OR (public.has_manager_permission('can_edit_projects') AND public.can_access_project(p_project_id))) THEN
    RAISE EXCEPTION 'Unauthorized to update this project';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found';
  END IF;

  SELECT * INTO v_stage FROM public.project_status_stages WHERE name = p_new_status;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid project status stage: %', p_new_status;
  END IF;

  v_effective_pct := COALESCE(
    p_progress_percent,
    CASE WHEN v_stage.is_terminal THEN 100 ELSE v_proj.progress_percent END
  );

  SELECT full_name, role INTO v_actor_name, v_actor_role
  FROM public.profiles WHERE id = auth.uid();

  UPDATE public.projects
  SET current_status = p_new_status,
      progress_percent = GREATEST(0, LEAST(100, COALESCE(v_effective_pct, 0))),
      expected_completion_date = COALESCE(p_expected_completion_date, expected_completion_date),
      actual_completion_date = CASE
        WHEN v_stage.is_terminal THEN COALESCE(actual_completion_date, CURRENT_DATE)
        ELSE NULL
      END,
      remarks = COALESCE(NULLIF(p_remarks, ''), remarks)
  WHERE id = p_project_id;

  INSERT INTO public.project_updates (
    project_id, previous_status, new_status, updated_by, remarks, attachment_urls,
    progress_date, progress_percent
  ) VALUES (
    p_project_id,
    v_proj.current_status,
    p_new_status,
    auth.uid(),
    p_remarks,
    COALESCE(p_attachment_urls, '[]'::jsonb),
    COALESCE(p_progress_date, CURRENT_DATE),
    GREATEST(0, LEAST(100, COALESCE(v_effective_pct, 0)))
  ) RETURNING * INTO v_update;

  IF v_actor_role = 'manager' THEN
    INSERT INTO public.notifications (
      recipient_role, title, message, category, related_entity_type, related_entity_id
    ) VALUES (
      'owner',
      'Daily Progress: ' || v_proj.order_code,
      v_actor_name || ' updated "' || v_proj.project_name || '" (' || p_new_status || ' • ' || COALESCE(v_effective_pct, 0) || '%)',
      'project_update',
      'project',
      p_project_id
    );
  END IF;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    v_actor_role,
    'project_status_updated',
    'project',
    p_project_id,
    jsonb_build_object(
      'order_code', v_proj.order_code,
      'previous_status', v_proj.current_status,
      'new_status', p_new_status,
      'progress_date', COALESCE(p_progress_date, CURRENT_DATE),
      'progress_percent', COALESCE(v_effective_pct, 0)
    )
  );

  RETURN v_update;
END;
$$;

-- 3. ATTENDANCE BRANCH OPTION ('main' | 'pollachi')
ALTER TABLE public.employee_attendance
  ADD COLUMN IF NOT EXISTS branch TEXT NOT NULL DEFAULT 'main' CHECK (branch IN ('main', 'pollachi'));

CREATE INDEX IF NOT EXISTS idx_employee_attendance_branch
  ON public.employee_attendance(branch, attendance_date DESC);

CREATE OR REPLACE FUNCTION public.upsert_employee_attendance(
  p_employee_id UUID,
  p_attendance_date DATE,
  p_shift_multiplier NUMERIC,
  p_project_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_branch TEXT DEFAULT 'main'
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
  v_branch TEXT;
  v_row public.employee_attendance%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_mark_attendance')) THEN
    RAISE EXCEPTION 'Unauthorized to mark or adjust employee attendance';
  END IF;

  IF p_shift_multiplier < 0 OR p_shift_multiplier > 10 THEN
    RAISE EXCEPTION 'Invalid shift multiplier (%). Must be between 0 and 10', p_shift_multiplier;
  END IF;

  v_branch := COALESCE(NULLIF(LOWER(TRIM(p_branch)), ''), 'main');
  IF v_branch NOT IN ('main', 'pollachi') THEN
    RAISE EXCEPTION 'Branch must be main or pollachi';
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
    daily_rate_snapshot, earned_amount, project_id, notes, branch, marked_by
  ) VALUES (
    p_employee_id, p_attendance_date, v_month, p_shift_multiplier,
    v_daily_rate, v_earned, p_project_id, NULLIF(TRIM(p_notes), ''), v_branch, auth.uid()
  )
  ON CONFLICT (employee_id, attendance_date)
  DO UPDATE SET
    salary_month = EXCLUDED.salary_month,
    shift_multiplier = EXCLUDED.shift_multiplier,
    daily_rate_snapshot = EXCLUDED.daily_rate_snapshot,
    earned_amount = EXCLUDED.earned_amount,
    project_id = EXCLUDED.project_id,
    notes = EXCLUDED.notes,
    branch = EXCLUDED.branch,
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
      'branch', v_branch,
      'earned_amount', v_earned
    )
  );

  RETURN v_row;
END;
$$;
