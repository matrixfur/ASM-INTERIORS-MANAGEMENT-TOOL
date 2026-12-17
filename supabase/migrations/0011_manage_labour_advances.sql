-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0011: Full Management of Labour Advances & Settlements
-- ============================================================================

ALTER TABLE public.salary_advances
  ADD COLUMN IF NOT EXISTS linked_transaction_id UUID REFERENCES public.account_transactions(id) ON DELETE SET NULL;

-- 1. Give standalone Advance -> also records Accounts Expense (Cash/UPI) cleanly
CREATE OR REPLACE FUNCTION public.record_salary_advance(
  p_employee_id UUID,
  p_amount NUMERIC,
  p_advance_date DATE DEFAULT CURRENT_DATE,
  p_payment_method TEXT DEFAULT 'cash',
  p_reference_number TEXT DEFAULT NULL,
  p_remarks TEXT DEFAULT NULL
)
RETURNS public.salary_advances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_mode TEXT;
  v_acc_id UUID;
  v_tx public.account_transactions%ROWTYPE;
  v_adv public.salary_advances%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to issue salary advances';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Advance amount must be greater than 0';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active employee record not found';
  END IF;

  v_mode := CASE WHEN COALESCE(p_payment_method, 'cash') = 'cash' THEN 'cash' ELSE 'upi' END;
  v_acc_id := public.ensure_mode_account(v_mode);

  UPDATE public.financial_accounts
  SET current_balance = current_balance - p_amount
  WHERE id = v_acc_id;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_name, payment_method, financial_account_id, reference_number,
    notes, idempotency_key, created_by
  ) VALUES (
    p_advance_date,
    'operating_expense',
    'outflow',
    p_amount,
    'Labour Advance • ' || v_emp.full_name,
    'Salary Advance',
    v_mode,
    v_acc_id,
    NULLIF(TRIM(p_reference_number), ''),
    NULLIF(TRIM(p_remarks), ''),
    'adv:' || gen_random_uuid()::TEXT,
    auth.uid()
  ) RETURNING * INTO v_tx;

  INSERT INTO public.salary_advances (
    employee_id, amount, remaining_amount, advance_date, payment_method,
    reference_number, remarks, linked_transaction_id, created_by
  ) VALUES (
    p_employee_id, p_amount, p_amount, p_advance_date, p_payment_method,
    NULLIF(TRIM(p_reference_number), ''), NULLIF(TRIM(p_remarks), ''), v_tx.id, auth.uid()
  ) RETURNING * INTO v_adv;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE WHEN public.is_owner() THEN 'owner' ELSE 'manager' END,
    'salary_advance_issued',
    'salary_advance',
    v_adv.id,
    jsonb_build_object('employee_id', p_employee_id, 'employee_name', v_emp.full_name, 'amount', p_amount)
  );

  RETURN v_adv;
END;
$$;

-- 2. Edit / Manage an Advance Paid to Labour (updates remaining balance & Accounts if linked)
CREATE OR REPLACE FUNCTION public.update_salary_advance(
  p_advance_id UUID,
  p_amount NUMERIC,
  p_remaining_amount NUMERIC,
  p_advance_date DATE,
  p_payment_method TEXT,
  p_reference_number TEXT DEFAULT NULL,
  p_remarks TEXT DEFAULT NULL
)
RETURNS public.salary_advances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.salary_advances%ROWTYPE;
  v_emp public.employees%ROWTYPE;
  v_old_tx public.account_transactions%ROWTYPE;
  v_mode TEXT;
  v_new_acc_id UUID;
  v_updated public.salary_advances%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to edit salary advances';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Advance amount must be greater than 0';
  END IF;

  IF p_remaining_amount < 0 OR p_remaining_amount > p_amount THEN
    RAISE EXCEPTION 'Remaining balance (%) must be between 0 and total amount (%)', p_remaining_amount, p_amount;
  END IF;

  SELECT * INTO v_old FROM public.salary_advances WHERE id = p_advance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Advance record not found';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_old.employee_id;

  IF v_old.linked_transaction_id IS NOT NULL THEN
    SELECT * INTO v_old_tx FROM public.account_transactions WHERE id = v_old.linked_transaction_id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_old_tx.amount
      WHERE id = v_old_tx.financial_account_id;

      v_mode := CASE WHEN COALESCE(p_payment_method, 'cash') = 'cash' THEN 'cash' ELSE 'upi' END;
      v_new_acc_id := public.ensure_mode_account(v_mode);

      UPDATE public.financial_accounts
      SET current_balance = current_balance - p_amount
      WHERE id = v_new_acc_id;

      UPDATE public.account_transactions
      SET transaction_date = p_advance_date,
          amount = p_amount,
          payment_method = v_mode,
          financial_account_id = v_new_acc_id,
          description = 'Labour Advance • ' || COALESCE(v_emp.full_name, 'Employee'),
          reference_number = NULLIF(TRIM(p_reference_number), ''),
          notes = NULLIF(TRIM(p_remarks), ''),
          updated_at = NOW()
      WHERE id = v_old_tx.id;
    END IF;
  END IF;

  UPDATE public.salary_advances
  SET amount = p_amount,
      remaining_amount = p_remaining_amount,
      advance_date = p_advance_date,
      payment_method = p_payment_method,
      reference_number = NULLIF(TRIM(p_reference_number), ''),
      remarks = NULLIF(TRIM(p_remarks), '')
  WHERE id = p_advance_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- 3. Delete an Advance Paid to Labour (restores Cash/UPI balance & removes Accounts link if linked)
CREATE OR REPLACE FUNCTION public.delete_salary_advance(
  p_advance_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.salary_advances%ROWTYPE;
  v_old_tx public.account_transactions%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to delete salary advances';
  END IF;

  SELECT * INTO v_old FROM public.salary_advances WHERE id = p_advance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Advance record not found';
  END IF;

  IF v_old.linked_transaction_id IS NOT NULL THEN
    SELECT * INTO v_old_tx FROM public.account_transactions WHERE id = v_old.linked_transaction_id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_old_tx.amount
      WHERE id = v_old_tx.financial_account_id;

      DELETE FROM public.salary_advances WHERE id = p_advance_id;
      DELETE FROM public.account_transactions WHERE id = v_old_tx.id;
      RETURN;
    END IF;
  END IF;

  DELETE FROM public.salary_advances WHERE id = p_advance_id;
END;
$$;

-- 4. Delete a Direct Settlement record and restore open balance on employee's advances
CREATE OR REPLACE FUNCTION public.delete_salary_advance_repayment(
  p_repayment_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rep public.salary_advance_repayments%ROWTYPE;
  v_to_restore NUMERIC(14, 2);
  v_adv RECORD;
  v_room NUMERIC(14, 2);
  v_add NUMERIC(14, 2);
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to delete advance settlements';
  END IF;

  SELECT * INTO v_rep FROM public.salary_advance_repayments WHERE id = p_repayment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement record not found';
  END IF;

  v_to_restore := v_rep.amount;

  FOR v_adv IN
    SELECT id, amount, remaining_amount
    FROM public.salary_advances
    WHERE employee_id = v_rep.employee_id AND remaining_amount < amount
    ORDER BY advance_date DESC, created_at DESC
    FOR UPDATE
  LOOP
    EXIT WHEN v_to_restore <= 0;
    v_room := v_adv.amount - v_adv.remaining_amount;
    v_add := LEAST(v_room, v_to_restore);
    UPDATE public.salary_advances
    SET remaining_amount = remaining_amount + v_add
    WHERE id = v_adv.id;
    v_to_restore := v_to_restore - v_add;
  END LOOP;

  DELETE FROM public.salary_advance_repayments WHERE id = p_repayment_id;
END;
$$;
