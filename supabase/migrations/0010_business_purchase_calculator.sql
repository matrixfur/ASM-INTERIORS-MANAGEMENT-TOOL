-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0010: Product Name, Quantity, Unit, Rate per Unit & Credit Calculator
--   for Business Purchases
-- ============================================================================

ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS product_name TEXT,
  ADD COLUMN IF NOT EXISTS quantity NUMERIC(14, 3),
  ADD COLUMN IF NOT EXISTS unit TEXT,
  ADD COLUMN IF NOT EXISTS rate_per_unit NUMERIC(14, 2);

CREATE OR REPLACE FUNCTION public.record_business_purchase(
  p_business_id UUID,
  p_purchase_date DATE,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_product_name TEXT DEFAULT NULL,
  p_quantity NUMERIC DEFAULT NULL,
  p_unit TEXT DEFAULT NULL,
  p_rate_per_unit NUMERIC DEFAULT NULL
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
    lender_id, principal_amount, interest_rate, disbursement_date, notes,
    product_name, quantity, unit, rate_per_unit, created_by
  ) VALUES (
    p_business_id,
    p_amount,
    0,
    p_purchase_date,
    NULLIF(TRIM(p_notes), ''),
    NULLIF(TRIM(p_product_name), ''),
    p_quantity,
    NULLIF(TRIM(p_unit), ''),
    p_rate_per_unit,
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
      'product_name', p_product_name,
      'quantity', p_quantity,
      'unit', p_unit,
      'rate_per_unit', p_rate_per_unit,
      'amount', p_amount,
      'purchase_date', p_purchase_date
    )
  );

  RETURN v_loan;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_business_purchase(
  p_loan_id UUID,
  p_purchase_date DATE,
  p_amount NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_product_name TEXT DEFAULT NULL,
  p_quantity NUMERIC DEFAULT NULL,
  p_unit TEXT DEFAULT NULL,
  p_rate_per_unit NUMERIC DEFAULT NULL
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
      notes = NULLIF(TRIM(p_notes), ''),
      product_name = NULLIF(TRIM(p_product_name), ''),
      quantity = p_quantity,
      unit = NULLIF(TRIM(p_unit), ''),
      rate_per_unit = p_rate_per_unit
  WHERE id = p_loan_id
  RETURNING * INTO v_updated;

  UPDATE public.lenders
  SET current_outstanding_balance = GREATEST(0, current_outstanding_balance + v_diff),
      updated_at = NOW()
  WHERE id = v_old.lender_id;

  RETURN v_updated;
END;
$$;
