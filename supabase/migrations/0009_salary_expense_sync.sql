-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0009: Automatic Sync of Paid Salaries -> Company Accounts Expenses
-- ============================================================================

ALTER TABLE public.salary_payments
  ADD COLUMN IF NOT EXISTS linked_transaction_id UUID REFERENCES public.account_transactions(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.record_salary_payment(
  p_employee_id UUID,
  p_salary_month TEXT,
  p_amount NUMERIC,
  p_advance_deducted NUMERIC DEFAULT 0,
  p_additional_deductions NUMERIC DEFAULT 0,
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_payment_method TEXT DEFAULT 'cash',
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
  v_mode TEXT;
  v_acc_id UUID;
  v_tx public.account_transactions%ROWTYPE;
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

  v_net_payable := GREATEST(0, v_expected - v_adv_ded - v_add_ded);
  IF p_expected_salary IS NOT NULL AND v_cash_paid > v_net_payable THEN
    v_overpaid := ROUND(v_cash_paid - v_net_payable, 2);
    v_salary_settled := v_expected;
  ELSE
    v_overpaid := 0;
    v_salary_settled := ROUND(v_cash_paid + v_adv_ded + v_add_ded, 2);
  END IF;

  -- Post Paid Salary automatically to Company Accounts -> Expenses (Cash or UPI)
  v_mode := CASE WHEN COALESCE(p_payment_method, 'cash') = 'cash' THEN 'cash' ELSE 'upi' END;
  v_acc_id := public.ensure_mode_account(v_mode);

  UPDATE public.financial_accounts
  SET current_balance = current_balance - v_cash_paid
  WHERE id = v_acc_id;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_name, payment_method, financial_account_id, reference_number,
    notes, idempotency_key, created_by
  ) VALUES (
    p_payment_date,
    'operating_expense',
    'outflow',
    v_cash_paid,
    'Salary Paid • ' || v_emp.full_name || ' (' ||
      COALESCE(TO_CHAR(p_period_start, 'DD Mon') || ' - ' || TO_CHAR(p_period_end, 'DD Mon'), p_salary_month) || ')',
    'Salary Expense',
    v_mode,
    v_acc_id,
    NULLIF(TRIM(p_reference_number), ''),
    NULLIF(TRIM(p_remarks), ''),
    v_key || ':sal_tx',
    auth.uid()
  ) RETURNING * INTO v_tx;

  INSERT INTO public.salary_payments (
    employee_id, salary_month, amount, advance_deducted, additional_deductions,
    net_paid, payment_date, payment_method, reference_number, idempotency_key,
    remarks, created_by, pay_period_type, period_start, period_end,
    expected_salary, overpaid_to_advance, linked_transaction_id
  ) VALUES (
    p_employee_id, p_salary_month, v_salary_settled, v_adv_ded, v_add_ded,
    v_cash_paid, p_payment_date, p_payment_method, p_reference_number, v_key,
    p_remarks, auth.uid(), COALESCE(p_pay_period_type, 'weekly'),
    p_period_start, p_period_end, v_expected, v_overpaid, v_tx.id
  ) RETURNING * INTO v_inserted;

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
      'overpaid_to_advance', v_overpaid,
      'linked_transaction_id', v_tx.id
    )
  );

  RETURN v_inserted;
END;
$$;
