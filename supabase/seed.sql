-- ============================================================================
-- ASM INTERIORS – Optional Initial Seed Reference
-- NOTE: Never hardcode Owner passwords in source code.
-- Step 1: Create your Owner user via Supabase Dashboard -> Authentication -> Users
-- Step 2: Copy that user's UUID and run the INSERT below in SQL Editor.
-- ============================================================================

-- Replace <OWNER_AUTH_USER_UUID> and <OWNER_EMAIL> before running:
/*
INSERT INTO public.profiles (id, full_name, email, phone, role, status, joining_date)
VALUES (
  '<OWNER_AUTH_USER_UUID>',
  'ASM Interiors Owner',
  '<OWNER_EMAIL>',
  '+91-0000000000',
  'owner',
  'active',
  CURRENT_DATE
)
ON CONFLICT (id) DO NOTHING;
*/

-- Optional default financial accounts (zero opening balance; edit as needed)
INSERT INTO public.financial_accounts (account_name, account_type, bank_name, opening_balance, current_balance)
VALUES
  ('Main Office Cash Register', 'cash', NULL, 0, 0),
  ('ASM Interiors Primary Current Account', 'bank', 'Primary Business Bank', 0, 0)
ON CONFLICT (account_name) DO NOTHING;
