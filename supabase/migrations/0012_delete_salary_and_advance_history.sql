-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0012: Delete Salary Payments & Clear Employee Advance History
-- ============================================================================

-- 1. Safely delete a Salary Payment (restores Cash/UPI + Accounts Expense + Advance balances)
CREATE OR REPLACE FUNCTION public.delete_salary_payment(
  p_payment_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.salary_payments%ROWTYPE;
  v_tx public.account_transactions%ROWTYPE;
  v_to_restore NUMERIC(14, 2);
  v_adv RECORD;
  v_room NUMERIC(14, 2);
  v_add NUMERIC(14, 2);
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to delete salary payment history';
  END IF;

  SELECT * INTO v_pay FROM public.salary_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Salary payment record not found';
  END IF;

  -- Restore any advance retaken in this salary payout
  v_to_restore := COALESCE(v_pay.advance_deducted, 0);
  IF v_to_restore > 0 THEN
    FOR v_adv IN
      SELECT id, amount, remaining_amount
      FROM public.salary_advances
      WHERE employee_id = v_pay.employee_id AND remaining_amount < amount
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
  END IF;

  -- Remove auto-advance created from overpayment if it still exists and hasn't been consumed
  IF COALESCE(v_pay.overpaid_to_advance, 0) > 0 THEN
    DELETE FROM public.salary_advances
    WHERE id = (
      SELECT id FROM public.salary_advances
      WHERE employee_id = v_pay.employee_id
        AND advance_date = v_pay.payment_date
        AND amount = v_pay.overpaid_to_advance
        AND remarks LIKE 'Auto-advance from salary overpayment%'
      ORDER BY created_at DESC
      LIMIT 1
    );
  END IF;

  DELETE FROM public.salary_payments WHERE id = p_payment_id;

  -- Remove linked Accounts Expense entry & restore Cash/UPI balance if present
  IF v_pay.linked_transaction_id IS NOT NULL THEN
    SELECT * INTO v_tx FROM public.account_transactions WHERE id = v_pay.linked_transaction_id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_tx.amount
      WHERE id = v_tx.financial_account_id;

      DELETE FROM public.account_transactions WHERE id = v_tx.id;
    END IF;
  END IF;
END;
$$;

-- 2. Clear ALL Advance & Settlement History for one Employee cleanly
CREATE OR REPLACE FUNCTION public.clear_employee_advance_history(
  p_employee_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adv public.salary_advances%ROWTYPE;
  v_tx public.account_transactions%ROWTYPE;
BEGIN
  IF NOT (public.is_owner() OR public.has_manager_permission('can_manage_salaries')) THEN
    RAISE EXCEPTION 'Unauthorized to clear employee advance history';
  END IF;

  DELETE FROM public.salary_advance_repayments WHERE employee_id = p_employee_id;

  FOR v_adv IN
    SELECT * FROM public.salary_advances
    WHERE employee_id = p_employee_id
    FOR UPDATE
  LOOP
    DELETE FROM public.salary_advances WHERE id = v_adv.id;

    IF v_adv.linked_transaction_id IS NOT NULL THEN
      SELECT * INTO v_tx FROM public.account_transactions WHERE id = v_adv.linked_transaction_id FOR UPDATE;
      IF FOUND THEN
        UPDATE public.financial_accounts
        SET current_balance = current_balance + v_tx.amount
        WHERE id = v_tx.financial_account_id;

        DELETE FROM public.account_transactions WHERE id = v_tx.id;
      END IF;
    END IF;
  END LOOP;
END;
$$;
