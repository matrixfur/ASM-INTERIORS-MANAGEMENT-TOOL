-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0007: Safe Atomic Delete for Account Entries
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_account_entry(
  p_transaction_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.account_transactions%ROWTYPE;
  v_child public.account_transactions%ROWTYPE;
  v_lp public.loan_payments%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can delete account entries';
  END IF;

  SELECT * INTO v_tx
  FROM public.account_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account entry not found';
  END IF;

  IF EXISTS (SELECT 1 FROM public.loans WHERE linked_transaction_id = p_transaction_id) THEN
    RAISE EXCEPTION 'Cannot delete a loan disbursement entry linked to Loans';
  END IF;

  -- If this entry was reversed by a compensating entry, undo and delete the compensating entry first
  FOR v_child IN
    SELECT * FROM public.account_transactions
    WHERE reversed_transaction_id = p_transaction_id
    FOR UPDATE
  LOOP
    IF v_child.direction = 'inflow' THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance - v_child.amount
      WHERE id = v_child.financial_account_id;
    ELSIF v_child.direction = 'outflow' THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_child.amount
      WHERE id = v_child.financial_account_id;
    ELSIF v_child.direction = 'transfer' AND v_child.destination_account_id IS NOT NULL THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_child.amount
      WHERE id = v_child.financial_account_id;
      UPDATE public.financial_accounts
      SET current_balance = current_balance - v_child.amount
      WHERE id = v_child.destination_account_id;
    END IF;

    DELETE FROM public.account_transactions WHERE id = v_child.id;
  END LOOP;

  -- If deleting a compensating reversal entry directly, un-mark the original entry
  IF v_tx.reversed_transaction_id IS NOT NULL THEN
    UPDATE public.account_transactions
    SET is_reversed = FALSE,
        reversal_reason = NULL,
        updated_at = NOW()
    WHERE id = v_tx.reversed_transaction_id;
  END IF;

  -- If linked to a lender payment, restore the lender's remaining balance and delete the payment record
  SELECT * INTO v_lp
  FROM public.loan_payments
  WHERE linked_transaction_id = p_transaction_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_lp.payment_type = 'principal' THEN
      UPDATE public.lenders
      SET current_outstanding_balance = current_outstanding_balance + v_lp.amount,
          updated_at = NOW()
      WHERE id = v_lp.lender_id;
    END IF;

    DELETE FROM public.loan_payments WHERE id = v_lp.id;
  END IF;

  -- Restore Cash / UPI / Bank account balance for this deleted entry
  IF v_tx.direction = 'inflow' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - v_tx.amount
    WHERE id = v_tx.financial_account_id;
  ELSIF v_tx.direction = 'outflow' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + v_tx.amount
    WHERE id = v_tx.financial_account_id;
  ELSIF v_tx.direction = 'transfer' AND v_tx.destination_account_id IS NOT NULL THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + v_tx.amount
    WHERE id = v_tx.financial_account_id;
    UPDATE public.financial_accounts
    SET current_balance = current_balance - v_tx.amount
    WHERE id = v_tx.destination_account_id;
  END IF;

  DELETE FROM public.account_transactions WHERE id = p_transaction_id;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'account_entry_deleted',
    'account_transaction',
    p_transaction_id,
    jsonb_build_object(
      'transaction_code', v_tx.transaction_code,
      'description', v_tx.description,
      'amount', v_tx.amount,
      'direction', v_tx.direction,
      'transaction_date', v_tx.transaction_date,
      'lender_id', v_tx.lender_id
    )
  );
END;
$$;
