-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0003: Atomic Business RPCs, Accounting Sync & Realtime Publication
-- ============================================================================

-- 1. OWNER APPROVE / REJECT EMPLOYEE REQUEST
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
    ELSIF v_req.request_type = 'deletion' THEN
      UPDATE public.employees
      SET status = 'archived',
          deleted_at = NOW(),
          notes = CONCAT_WS(E'\n', notes, 'Archived via approved manager request: ' || v_req.reason)
      WHERE id = v_req.target_employee_id;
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

-- 2. RECORD SALARY PAYMENT WITH DUPLICATE PROTECTION & ADVANCE DEDUCTION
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
  p_idempotency_key TEXT DEFAULT NULL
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
  v_net NUMERIC(14, 2);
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
  IF NOT FOUND OR v_emp.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Active employee record not found';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Gross salary amount must be greater than 0';
  END IF;

  IF v_emp.salary_type = 'monthly' THEN
    IF EXISTS (
      SELECT 1 FROM public.salary_payments
      WHERE employee_id = p_employee_id AND salary_month = p_salary_month
    ) THEN
      RAISE EXCEPTION 'Duplicate salary payment blocked: monthly salary for % already paid in %',
        v_emp.full_name, p_salary_month;
    END IF;
  END IF;

  v_net := p_amount - COALESCE(p_advance_deducted, 0) - COALESCE(p_additional_deductions, 0);
  IF v_net < 0 THEN
    RAISE EXCEPTION 'Total deductions exceed gross salary amount';
  END IF;

  -- Deduct from open salary advances (FIFO)
  v_remaining_to_deduct := COALESCE(p_advance_deducted, 0);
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
      RAISE EXCEPTION 'Advance deduction (%) exceeds employee open advance balance', p_advance_deducted;
    END IF;
  END IF;

  INSERT INTO public.salary_payments (
    employee_id, salary_month, amount, advance_deducted, additional_deductions,
    net_paid, payment_date, payment_method, reference_number, idempotency_key,
    remarks, created_by
  ) VALUES (
    p_employee_id, p_salary_month, p_amount, COALESCE(p_advance_deducted, 0),
    COALESCE(p_additional_deductions, 0), v_net, p_payment_date, p_payment_method,
    p_reference_number, v_key, p_remarks, auth.uid()
  ) RETURNING * INTO v_inserted;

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
      'net_paid', v_net
    )
  );

  RETURN v_inserted;
END;
$$;

-- 3. UPDATE PROJECT STATUS WITH REALTIME ACTIVITY & OWNER NOTIFICATION
CREATE OR REPLACE FUNCTION public.update_project_status_with_log(
  p_project_id UUID,
  p_new_status TEXT,
  p_remarks TEXT DEFAULT NULL,
  p_attachment_urls JSONB DEFAULT '[]'::jsonb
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

  SELECT full_name, role INTO v_actor_name, v_actor_role
  FROM public.profiles WHERE id = auth.uid();

  UPDATE public.projects
  SET current_status = p_new_status,
      actual_completion_date = CASE
        WHEN v_stage.is_terminal THEN COALESCE(actual_completion_date, CURRENT_DATE)
        ELSE NULL
      END,
      remarks = COALESCE(NULLIF(p_remarks, ''), remarks)
  WHERE id = p_project_id;

  INSERT INTO public.project_updates (
    project_id, previous_status, new_status, updated_by, remarks, attachment_urls
  ) VALUES (
    p_project_id, v_proj.current_status, p_new_status, auth.uid(), p_remarks, COALESCE(p_attachment_urls, '[]'::jsonb)
  ) RETURNING * INTO v_update;

  -- Notify Owner when a manager updates a project
  IF v_actor_role = 'manager' THEN
    INSERT INTO public.notifications (
      recipient_role, title, message, category, related_entity_type, related_entity_id
    ) VALUES (
      'owner',
      'Project Update: ' || v_proj.order_code,
      v_actor_name || ' moved "' || v_proj.project_name || '" from ' || v_proj.current_status || ' to ' || p_new_status,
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
      'new_status', p_new_status
    )
  );

  RETURN v_update;
END;
$$;

-- 4. RECORD COMPANY TRANSACTION WITH ATOMIC LENDER LEDGER SYNCHRONIZATION
CREATE OR REPLACE FUNCTION public.record_company_transaction(
  p_transaction_date DATE,
  p_transaction_type TEXT,
  p_amount NUMERIC,
  p_description TEXT,
  p_financial_account_id UUID,
  p_payment_method TEXT DEFAULT 'bank_transfer',
  p_direction TEXT DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_category_name TEXT DEFAULT NULL,
  p_destination_account_id UUID DEFAULT NULL,
  p_lender_id UUID DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_vendor_name TEXT DEFAULT NULL,
  p_reference_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_attachment_urls JSONB DEFAULT '[]'::jsonb,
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
  v_tx public.account_transactions%ROWTYPE;
  v_dir TEXT;
  v_src_acc public.financial_accounts%ROWTYPE;
  v_dst_acc public.financial_accounts%ROWTYPE;
  v_lender public.lenders%ROWTYPE;
  v_loan_id UUID;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can record company financial transactions';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive';
  END IF;

  v_key := COALESCE(NULLIF(p_idempotency_key, ''), gen_random_uuid()::TEXT);
  SELECT * INTO v_existing FROM public.account_transactions WHERE idempotency_key = v_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Determine canonical accounting direction
  v_dir := COALESCE(
    NULLIF(p_direction, ''),
    CASE p_transaction_type
      WHEN 'income' THEN 'inflow'
      WHEN 'customer_payment' THEN 'inflow'
      WHEN 'loan_received' THEN 'inflow'
      WHEN 'bank_transfer' THEN 'transfer'
      ELSE 'outflow'
    END
  );

  SELECT * INTO v_src_acc FROM public.financial_accounts WHERE id = p_financial_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source financial account not found';
  END IF;

  IF v_dir = 'transfer' THEN
    IF p_destination_account_id IS NULL OR p_destination_account_id = p_financial_account_id THEN
      RAISE EXCEPTION 'Internal transfer requires a distinct destination account';
    END IF;
    SELECT * INTO v_dst_acc FROM public.financial_accounts WHERE id = p_destination_account_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination financial account not found';
    END IF;
    UPDATE public.financial_accounts SET current_balance = current_balance - p_amount WHERE id = p_financial_account_id;
    UPDATE public.financial_accounts SET current_balance = current_balance + p_amount WHERE id = p_destination_account_id;
  ELSIF v_dir = 'inflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance + p_amount WHERE id = p_financial_account_id;
  ELSE
    UPDATE public.financial_accounts SET current_balance = current_balance - p_amount WHERE id = p_financial_account_id;
  END IF;

  IF p_transaction_type IN ('loan_received', 'loan_repayment', 'interest_payment') AND p_lender_id IS NULL THEN
    RAISE EXCEPTION 'Lender selection is required for % transactions', p_transaction_type;
  END IF;

  IF p_lender_id IS NOT NULL THEN
    SELECT * INTO v_lender FROM public.lenders WHERE id = p_lender_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected lender not found';
    END IF;

    IF p_transaction_type = 'loan_repayment' AND p_amount > v_lender.current_outstanding_balance THEN
      RAISE EXCEPTION 'Principal repayment (%) exceeds lender outstanding balance (%)',
        p_amount, v_lender.current_outstanding_balance;
    END IF;
  END IF;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_id, category_name, payment_method, financial_account_id,
    destination_account_id, lender_id, customer_id, vendor_name,
    reference_number, notes, attachment_urls, idempotency_key, created_by
  ) VALUES (
    p_transaction_date, p_transaction_type, v_dir, p_amount, p_description,
    p_category_id, p_category_name, p_payment_method, p_financial_account_id,
    p_destination_account_id, p_lender_id, p_customer_id, p_vendor_name,
    p_reference_number, p_notes, COALESCE(p_attachment_urls, '[]'::jsonb), v_key, auth.uid()
  ) RETURNING * INTO v_tx;

  -- Automatic Lender Ledger Synchronization
  IF p_lender_id IS NOT NULL THEN
    IF p_transaction_type = 'loan_received' THEN
      INSERT INTO public.loans (
        lender_id, principal_amount, interest_rate, disbursement_date,
        due_date, linked_transaction_id, notes, created_by
      ) VALUES (
        p_lender_id, p_amount, v_lender.interest_rate, p_transaction_date,
        v_lender.due_date, v_tx.id, p_description, auth.uid()
      ) RETURNING id INTO v_loan_id;

      UPDATE public.account_transactions SET loan_id = v_loan_id WHERE id = v_tx.id;
      UPDATE public.lenders
      SET current_outstanding_balance = current_outstanding_balance + p_amount
      WHERE id = p_lender_id;

    ELSIF p_transaction_type = 'loan_repayment' THEN
      INSERT INTO public.loan_payments (
        lender_id, payment_type, amount, payment_date, payment_method,
        reference_number, linked_transaction_id, notes, idempotency_key, created_by
      ) VALUES (
        p_lender_id, 'principal', p_amount, p_transaction_date, p_payment_method,
        p_reference_number, v_tx.id, p_description, v_key || ':lp', auth.uid()
      );

      UPDATE public.lenders
      SET current_outstanding_balance = current_outstanding_balance - p_amount
      WHERE id = p_lender_id;

    ELSIF p_transaction_type = 'interest_payment' THEN
      INSERT INTO public.loan_payments (
        lender_id, payment_type, amount, payment_date, payment_method,
        reference_number, linked_transaction_id, notes, idempotency_key, created_by
      ) VALUES (
        p_lender_id, 'interest', p_amount, p_transaction_date, p_payment_method,
        p_reference_number, v_tx.id, p_description, v_key || ':lp', auth.uid()
      );
    END IF;
  END IF;

  INSERT INTO public.notifications (
    recipient_id, recipient_role, title, message, category, related_entity_type, related_entity_id
  ) VALUES (
    auth.uid(),
    'owner',
    'Transaction Recorded: ' || v_tx.transaction_code,
    p_description || ' (' || p_transaction_type || ' - ' || p_amount || ')',
    'financial',
    'account_transaction',
    v_tx.id
  );

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'financial_transaction_recorded',
    'account_transaction',
    v_tx.id,
    jsonb_build_object(
      'transaction_code', v_tx.transaction_code,
      'transaction_type', p_transaction_type,
      'amount', p_amount,
      'lender_id', p_lender_id
    )
  );

  SELECT * INTO v_tx FROM public.account_transactions WHERE id = v_tx.id;
  RETURN v_tx;
END;
$$;

-- 5. REVERSE COMPANY TRANSACTION (PRESERVES FULL AUDIT TRAIL)
CREATE OR REPLACE FUNCTION public.reverse_company_transaction(
  p_transaction_id UUID,
  p_reason TEXT
)
RETURNS public.account_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orig public.account_transactions%ROWTYPE;
  v_rev public.account_transactions%ROWTYPE;
  v_rev_dir TEXT;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the Owner can reverse transactions';
  END IF;

  SELECT * INTO v_orig FROM public.account_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_orig.is_reversed THEN
    RAISE EXCEPTION 'Transaction % has already been reversed', v_orig.transaction_code;
  END IF;

  IF v_orig.reversed_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'A reversal entry cannot itself be reversed';
  END IF;

  -- Reverse account balance movements
  IF v_orig.direction = 'transfer' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance + v_orig.amount WHERE id = v_orig.financial_account_id;
    UPDATE public.financial_accounts SET current_balance = current_balance - v_orig.amount WHERE id = v_orig.destination_account_id;
    v_rev_dir := 'transfer';
  ELSIF v_orig.direction = 'inflow' THEN
    UPDATE public.financial_accounts SET current_balance = current_balance - v_orig.amount WHERE id = v_orig.financial_account_id;
    v_rev_dir := 'outflow';
  ELSE
    UPDATE public.financial_accounts SET current_balance = current_balance + v_orig.amount WHERE id = v_orig.financial_account_id;
    v_rev_dir := 'inflow';
  END IF;

  -- Reverse lender principal balance if linked
  IF v_orig.lender_id IS NOT NULL THEN
    IF v_orig.transaction_type = 'loan_received' THEN
      UPDATE public.lenders
      SET current_outstanding_balance = GREATEST(0, current_outstanding_balance - v_orig.amount)
      WHERE id = v_orig.lender_id;
    ELSIF v_orig.transaction_type = 'loan_repayment' THEN
      UPDATE public.lenders
      SET current_outstanding_balance = current_outstanding_balance + v_orig.amount
      WHERE id = v_orig.lender_id;
    END IF;
  END IF;

  UPDATE public.account_transactions
  SET is_reversed = TRUE,
      reversal_reason = p_reason
  WHERE id = v_orig.id;

  INSERT INTO public.account_transactions (
    transaction_date, transaction_type, direction, amount, description,
    category_id, category_name, payment_method,
    financial_account_id, destination_account_id, lender_id,
    reference_number, notes, idempotency_key, is_reversed,
    reversed_transaction_id, reversal_reason, created_by
  ) VALUES (
    CURRENT_DATE,
    v_orig.transaction_type,
    v_rev_dir,
    v_orig.amount,
    'REVERSAL of ' || v_orig.transaction_code || ': ' || v_orig.description,
    v_orig.category_id,
    v_orig.category_name,
    v_orig.payment_method,
    CASE WHEN v_orig.direction = 'transfer' THEN v_orig.destination_account_id ELSE v_orig.financial_account_id END,
    CASE WHEN v_orig.direction = 'transfer' THEN v_orig.financial_account_id ELSE NULL END,
    v_orig.lender_id,
    v_orig.reference_number,
    'Reversal Reason: ' || p_reason,
    'rev_' || v_orig.id::TEXT,
    TRUE,
    v_orig.id,
    p_reason,
    auth.uid()
  ) RETURNING * INTO v_rev;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'owner',
    'financial_transaction_reversed',
    'account_transaction',
    v_orig.id,
    jsonb_build_object('original_code', v_orig.transaction_code, 'reversal_code', v_rev.transaction_code, 'reason', p_reason)
  );

  RETURN v_rev;
END;
$$;

-- 6. ENABLE SUPABASE REALTIME FOR LIVE DASHBOARD & NOTIFICATIONS
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.projects,
      public.project_updates,
      public.notifications,
      public.employee_requests,
      public.account_transactions,
      public.lenders;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
