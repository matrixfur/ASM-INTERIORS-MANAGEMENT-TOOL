-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0006: Simplified Cash/UPI Accounts & Lender Company Payment Sync
-- ============================================================================

-- 1. Helper to resolve or auto-create Cash / UPI accounts
CREATE OR REPLACE FUNCTION public.ensure_mode_account(p_mode TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type TEXT;
  v_acc_id UUID;
BEGIN
  IF p_mode = 'cash' THEN
    v_type := 'cash';
  ELSIF p_mode = 'upi' THEN
    v_type := 'bank';
  ELSE
    RAISE EXCEPTION 'Unsupported payment mode: %. Use cash or upi', p_mode;
  END IF;

  SELECT id INTO v_acc_id
  FROM public.financial_accounts
  WHERE account_type = v_type AND is_active = TRUE
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_acc_id IS NULL THEN
    INSERT INTO public.financial_accounts (
      account_name, account_type, opening_balance, current_balance, is_active, created_by
    ) VALUES (
      CASE WHEN v_type = 'cash' THEN 'Main Cash Account' ELSE 'UPI / Bank Account' END,
      v_type,
      0,
      0,
      TRUE,
      auth.uid()
    )
    ON CONFLICT (account_name) DO UPDATE SET is_active = TRUE
    RETURNING id INTO v_acc_id;
  END IF;

  RETURN v_acc_id;
END;
$$;

-- 2. Simple Income / Expense entry (Particulars + Cash or UPI + Amount + Date)
CREATE OR REPLACE FUNCTION public.record_simple_account_entry(
  p_date DATE,
  p_entry_type TEXT,
  p_particulars TEXT,
  p_payment_mode TEXT,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS public.account_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT;
  v_existing public.account_transactions%ROWTYPE;
  v_acc_id UUID;
  v_dir TEXT;
  v_tx public.account_transactions%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can record account entries';
  END IF;

  IF p_entry_type NOT IN ('income', 'operating_expense') THEN
    RAISE EXCEPTION 'Entry type must be income or operating_expense';
  END IF;

  IF p_payment_mode NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Payment mode must be cash or upi';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than 0';
  END IF;

  v_key := COALESCE(NULLIF(p_idempotency_key, ''), gen_random_uuid()::TEXT);
  SELECT * INTO v_existing FROM public.account_transactions WHERE idempotency_key = v_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  v_acc_id := public.ensure_mode_account(p_payment_mode);
  v_dir := CASE WHEN p_entry_type = 'income' THEN 'inflow' ELSE 'outflow' END;

  IF v_dir = 'inflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance + p_amount WHERE id = v_acc_id;
  ELSE
    UPDATE public.financial_accounts SET current_balance = current_balance - p_amount WHERE id = v_acc_id;
  END IF;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_name, payment_method, financial_account_id, notes, idempotency_key, created_by
  ) VALUES (
    p_date,
    p_entry_type,
    v_dir,
    p_amount,
    TRIM(p_particulars),
    CASE WHEN p_entry_type = 'income' THEN 'Income' ELSE 'Expense' END,
    p_payment_mode,
    v_acc_id,
    NULLIF(TRIM(p_notes), ''),
    v_key,
    auth.uid()
  ) RETURNING * INTO v_tx;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'account_entry_recorded',
    'account_transaction',
    v_tx.id,
    jsonb_build_object('type', p_entry_type, 'mode', p_payment_mode, 'amount', p_amount, 'particulars', p_particulars)
  );

  RETURN v_tx;
END;
$$;

-- 3. Edit an existing Income / Expense entry cleanly (adjusts Cash/UPI balances atomically)
CREATE OR REPLACE FUNCTION public.update_simple_account_entry(
  p_transaction_id UUID,
  p_date DATE,
  p_entry_type TEXT,
  p_particulars TEXT,
  p_payment_mode TEXT,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.account_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.account_transactions%ROWTYPE;
  v_new_acc_id UUID;
  v_new_dir TEXT;
  v_updated public.account_transactions%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can edit account entries';
  END IF;

  IF p_entry_type NOT IN ('income', 'operating_expense') THEN
    RAISE EXCEPTION 'Entry type must be income or operating_expense';
  END IF;

  IF p_payment_mode NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Payment mode must be cash or upi';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than 0';
  END IF;

  SELECT * INTO v_old FROM public.account_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_old.lender_id IS NOT NULL THEN
    RAISE EXCEPTION 'Edit lender-linked payments from the Lenders page so both ledgers remain synchronized';
  END IF;

  -- Reverse old balance effect
  IF v_old.direction = 'inflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance - v_old.amount WHERE id = v_old.financial_account_id;
  ELSIF v_old.direction = 'outflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance + v_old.amount WHERE id = v_old.financial_account_id;
  END IF;

  -- Apply new balance effect
  v_new_acc_id := public.ensure_mode_account(p_payment_mode);
  v_new_dir := CASE WHEN p_entry_type = 'income' THEN 'inflow' ELSE 'outflow' END;

  IF v_new_dir = 'inflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance + p_amount WHERE id = v_new_acc_id;
  ELSE
    UPDATE public.financial_accounts SET current_balance = current_balance - p_amount WHERE id = v_new_acc_id;
  END IF;

  UPDATE public.account_transactions
  SET transaction_date = p_date,
      transaction_type = p_entry_type,
      direction = v_new_dir,
      amount = p_amount,
      description = TRIM(p_particulars),
      category_name = CASE WHEN p_entry_type = 'income' THEN 'Income' ELSE 'Expense' END,
      payment_method = p_payment_mode,
      financial_account_id = v_new_acc_id,
      notes = NULLIF(TRIM(p_notes), ''),
      updated_at = NOW()
  WHERE id = p_transaction_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- 4. Record Lender Payment -> Auto-posts to Company Accounts Expenses with Company Name, Amount & Date
CREATE OR REPLACE FUNCTION public.record_lender_payment(
  p_lender_id UUID,
  p_payment_date DATE,
  p_amount NUMERIC,
  p_payment_mode TEXT DEFAULT 'upi',
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS public.loan_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT;
  v_existing public.loan_payments%ROWTYPE;
  v_lender public.lenders%ROWTYPE;
  v_acc_id UUID;
  v_tx public.account_transactions%ROWTYPE;
  v_lp public.loan_payments%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can record lender payments';
  END IF;

  IF p_payment_mode NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Payment mode must be cash or upi';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  v_key := COALESCE(NULLIF(p_idempotency_key, ''), gen_random_uuid()::TEXT);
  SELECT * INTO v_existing FROM public.loan_payments WHERE idempotency_key = v_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_lender FROM public.lenders WHERE id = p_lender_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lender company not found';
  END IF;

  IF p_amount > v_lender.current_outstanding_balance THEN
    RAISE EXCEPTION 'Payment (%) exceeds remaining amount to pay (%) for %',
      p_amount, v_lender.current_outstanding_balance, v_lender.company_name;
  END IF;

  v_acc_id := public.ensure_mode_account(p_payment_mode);
  UPDATE public.financial_accounts SET current_balance = current_balance - p_amount WHERE id = v_acc_id;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_name, payment_method, financial_account_id, lender_id,
    notes, idempotency_key, created_by
  ) VALUES (
    p_payment_date,
    'operating_expense',
    'outflow',
    p_amount,
    v_lender.company_name || COALESCE(' • ' || NULLIF(TRIM(p_notes), ''), ''),
    'Lender Payment',
    p_payment_mode,
    v_acc_id,
    p_lender_id,
    NULLIF(TRIM(p_notes), ''),
    v_key || ':tx',
    auth.uid()
  ) RETURNING * INTO v_tx;

  INSERT INTO public.loan_payments (
    lender_id, payment_type, amount, payment_date, payment_method,
    linked_transaction_id, notes, idempotency_key, created_by
  ) VALUES (
    p_lender_id, 'principal', p_amount, p_payment_date, p_payment_mode,
    v_tx.id, NULLIF(TRIM(p_notes), ''), v_key, auth.uid()
  ) RETURNING * INTO v_lp;

  UPDATE public.lenders
  SET current_outstanding_balance = current_outstanding_balance - p_amount,
      updated_at = NOW()
  WHERE id = p_lender_id;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'lender_payment_recorded',
    'loan_payment',
    v_lp.id,
    jsonb_build_object(
      'lender_id', p_lender_id,
      'company_name', v_lender.company_name,
      'amount', p_amount,
      'payment_mode', p_payment_mode,
      'payment_date', p_payment_date
    )
  );

  RETURN v_lp;
END;
$$;

-- 5. Edit Lender Payment -> Atomically updates Lender balance AND linked Accounts Expense entry
CREATE OR REPLACE FUNCTION public.update_lender_payment(
  p_loan_payment_id UUID,
  p_payment_date DATE,
  p_amount NUMERIC,
  p_payment_mode TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.loan_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_lp public.loan_payments%ROWTYPE;
  v_lender public.lenders%ROWTYPE;
  v_old_tx public.account_transactions%ROWTYPE;
  v_new_acc_id UUID;
  v_available_balance NUMERIC(14, 2);
  v_updated_lp public.loan_payments%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can edit lender payments';
  END IF;

  IF p_payment_mode NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Payment mode must be cash or upi';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  SELECT * INTO v_old_lp FROM public.loan_payments WHERE id = p_loan_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found';
  END IF;

  SELECT * INTO v_lender FROM public.lenders WHERE id = v_old_lp.lender_id FOR UPDATE;

  -- Restore previous payment to calculate maximum allowed new amount
  v_available_balance := v_lender.current_outstanding_balance + v_old_lp.amount;
  IF p_amount > v_available_balance THEN
    RAISE EXCEPTION 'Updated amount (%) exceeds total remaining balance (%) for %',
      p_amount, v_available_balance, v_lender.company_name;
  END IF;

  UPDATE public.lenders
  SET current_outstanding_balance = v_available_balance - p_amount,
      updated_at = NOW()
  WHERE id = v_lender.id;

  UPDATE public.loan_payments
  SET amount = p_amount,
      payment_date = p_payment_date,
      payment_method = p_payment_mode,
      notes = NULLIF(TRIM(p_notes), '')
  WHERE id = p_loan_payment_id
  RETURNING * INTO v_updated_lp;

  IF v_old_lp.linked_transaction_id IS NOT NULL THEN
    SELECT * INTO v_old_tx FROM public.account_transactions WHERE id = v_old_lp.linked_transaction_id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance + v_old_tx.amount
      WHERE id = v_old_tx.financial_account_id;

      v_new_acc_id := public.ensure_mode_account(p_payment_mode);
      UPDATE public.financial_accounts
      SET current_balance = current_balance - p_amount
      WHERE id = v_new_acc_id;

      UPDATE public.account_transactions
      SET transaction_date = p_payment_date,
          amount = p_amount,
          payment_method = p_payment_mode,
          financial_account_id = v_new_acc_id,
          description = v_lender.company_name || COALESCE(' • ' || NULLIF(TRIM(p_notes), ''), ''),
          notes = NULLIF(TRIM(p_notes), ''),
          updated_at = NOW()
      WHERE id = v_old_tx.id;
    END IF;
  END IF;

  RETURN v_updated_lp;
END;
$$;

-- 6. Edit Lender Company Details (Company Name, Owner Name, Total Payment Needed)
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
  v_paid NUMERIC(14, 2);
  v_updated public.lenders%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can edit lender companies';
  END IF;

  IF p_total_to_pay < 0 THEN
    RAISE EXCEPTION 'Total payment to pay cannot be negative';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
  FROM public.loan_payments
  WHERE lender_id = p_lender_id AND payment_type = 'principal';

  UPDATE public.lenders
  SET company_name = TRIM(p_company_name),
      contact_person = NULLIF(TRIM(p_owner_name), ''),
      opening_outstanding_balance = p_total_to_pay,
      current_outstanding_balance = GREATEST(0, p_total_to_pay - v_paid),
      phone = NULLIF(TRIM(p_phone), ''),
      notes = NULLIF(TRIM(p_notes), ''),
      updated_at = NOW()
  WHERE id = p_lender_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lender company not found';
  END IF;

  -- Keep linked Accounts Expense descriptions synced with updated company name
  UPDATE public.account_transactions tx
  SET description = v_updated.company_name || COALESCE(' • ' || NULLIF(TRIM(tx.notes), ''), '')
  WHERE tx.lender_id = p_lender_id AND tx.category_name = 'Lender Payment';

  RETURN v_updated;
END;
$$;
