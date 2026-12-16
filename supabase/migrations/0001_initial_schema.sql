-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0001: Normalized PostgreSQL Schema, Constraints, Indexes, Triggers
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequences for human-readable business codes
CREATE SEQUENCE IF NOT EXISTS seq_manager_code START 1;
CREATE SEQUENCE IF NOT EXISTS seq_employee_code START 1;
CREATE SEQUENCE IF NOT EXISTS seq_order_code START 1;
CREATE SEQUENCE IF NOT EXISTS seq_lender_code START 1;
CREATE SEQUENCE IF NOT EXISTS seq_transaction_code START 1;

-- Utility trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. COMPANY SETTINGS
-- ============================================================================
CREATE TABLE public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL DEFAULT 'ASM INTERIORS',
  app_name TEXT NOT NULL DEFAULT 'ASM INTERIORS – Business Management System',
  logo_url TEXT,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  address TEXT,
  phone TEXT,
  email TEXT,
  gst_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_company_settings_updated_at
  BEFORE UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.company_settings (company_name, app_name, currency_code)
VALUES ('ASM INTERIORS', 'ASM INTERIORS – Business Management System', 'INR')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- 2. PROFILES & MANAGER PERMISSIONS
-- ============================================================================
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  manager_code TEXT UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_profiles_role_status ON public.profiles(role, status);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.assign_manager_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.role = 'manager' AND (NEW.manager_code IS NULL OR NEW.manager_code = '') THEN
    NEW.manager_code := 'MGR-' || LPAD(nextval('seq_manager_code')::TEXT, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_manager_code
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.assign_manager_code();

-- Restrictive defaults for every new manager
CREATE TABLE public.manager_permissions (
  manager_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_view_employees BOOLEAN NOT NULL DEFAULT FALSE,
  can_submit_employee_requests BOOLEAN NOT NULL DEFAULT FALSE,
  can_view_salaries BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_salaries BOOLEAN NOT NULL DEFAULT FALSE,
  can_create_projects BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit_projects BOOLEAN NOT NULL DEFAULT FALSE,
  can_view_projects BOOLEAN NOT NULL DEFAULT FALSE,
  can_assign_employees BOOLEAN NOT NULL DEFAULT FALSE,
  can_access_reports BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_manager_permissions_updated_at
  BEFORE UPDATE ON public.manager_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. EMPLOYEES & EMPLOYEE REQUESTS
-- ============================================================================
CREATE TABLE public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code TEXT NOT NULL UNIQUE DEFAULT ('EMP-' || LPAD(nextval('seq_employee_code')::TEXT, 4, '0')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT,
  designation TEXT NOT NULL,
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  employment_type TEXT NOT NULL CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'daily_worker')),
  salary_type TEXT NOT NULL CHECK (salary_type IN ('daily', 'monthly')),
  salary_amount NUMERIC(14, 2) NOT NULL CHECK (salary_amount >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_employees_status ON public.employees(status) WHERE deleted_at IS NULL;
CREATE INDEX idx_employees_name ON public.employees(full_name);

CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.employee_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('addition', 'deletion')),
  requested_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_employee_id UUID REFERENCES public.employees(id) ON DELETE RESTRICT,
  employee_name TEXT NOT NULL,
  phone TEXT,
  designation TEXT,
  employment_type TEXT CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'daily_worker')),
  salary_type TEXT CHECK (salary_type IN ('daily', 'monthly')),
  proposed_salary NUMERIC(14, 2) CHECK (proposed_salary IS NULL OR proposed_salary >= 0),
  joining_date DATE,
  additional_info TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_deletion_target CHECK (
    (request_type = 'deletion' AND target_employee_id IS NOT NULL)
    OR request_type = 'addition'
  )
);

CREATE INDEX idx_employee_requests_status ON public.employee_requests(status, created_at DESC);
CREATE INDEX idx_employee_requests_requester ON public.employee_requests(requested_by);

CREATE TRIGGER trg_employee_requests_updated_at
  BEFORE UPDATE ON public.employee_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. EMPLOYEE SALARY ACCOUNTS
-- ============================================================================
CREATE TABLE public.employee_salary_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL UNIQUE REFERENCES public.employees(id) ON DELETE CASCADE,
  salary_type TEXT NOT NULL CHECK (salary_type IN ('daily', 'monthly')),
  base_rate NUMERIC(14, 2) NOT NULL CHECK (base_rate >= 0),
  overtime_rate NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (overtime_rate >= 0),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_employee_salary_settings_updated_at
  BEFORE UPDATE ON public.employee_salary_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.salary_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  salary_month TEXT NOT NULL CHECK (salary_month ~ '^\d{4}-\d{2}$'),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  advance_deducted NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (advance_deducted >= 0),
  additional_deductions NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (additional_deductions >= 0),
  net_paid NUMERIC(14, 2) NOT NULL CHECK (net_paid >= 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  reference_number TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  remarks TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_salary_payments_emp_month ON public.salary_payments(employee_id, salary_month);

CREATE TABLE public.salary_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  remaining_amount NUMERIC(14, 2) NOT NULL CHECK (remaining_amount >= 0),
  advance_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  reference_number TEXT,
  remarks TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_salary_advances_emp ON public.salary_advances(employee_id, advance_date DESC);

CREATE TABLE public.salary_deductions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  salary_month TEXT NOT NULL CHECK (salary_month ~ '^\d{4}-\d{2}$'),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  deduction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_salary_deductions_emp ON public.salary_deductions(employee_id, salary_month);

-- ============================================================================
-- 5. CUSTOMERS, ORDERS & PROJECTS
-- ============================================================================
CREATE TABLE public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customers_phone ON public.customers(phone);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.project_status_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE,
  is_terminal BOOLEAN NOT NULL DEFAULT FALSE,
  color_token TEXT NOT NULL DEFAULT 'info',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.project_status_stages (name, sort_order, is_terminal, color_token)
VALUES
  ('New Order', 1, FALSE, 'info'),
  ('Measurement Completed', 2, FALSE, 'info'),
  ('Design in Progress', 3, FALSE, 'warning'),
  ('Material Purchasing', 4, FALSE, 'warning'),
  ('Work in Progress', 5, FALSE, 'default'),
  ('Final Finishing', 6, FALSE, 'default'),
  ('Completed', 7, TRUE, 'success')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE DEFAULT ('ORD-' || LPAD(nextval('seq_order_code')::TEXT, 4, '0')),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  project_name TEXT NOT NULL,
  description TEXT,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  start_date DATE,
  expected_completion_date DATE,
  actual_completion_date DATE,
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days >= 0),
  budget NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (budget >= 0),
  assigned_manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  current_status TEXT NOT NULL DEFAULT 'New Order',
  remarks TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_projects_manager ON public.projects(assigned_manager_id);
CREATE INDEX idx_projects_status ON public.projects(current_status);
CREATE INDEX idx_projects_dates ON public.projects(order_date DESC, expected_completion_date);

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.project_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  role_on_project TEXT,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, employee_id)
);

CREATE TABLE public.project_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  updated_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  remarks TEXT,
  attachment_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_project_updates_project ON public.project_updates(project_id, created_at DESC);

-- ============================================================================
-- 6. FINANCIAL ACCOUNTS, LENDERS & LEDGER TRANSACTIONS
-- ============================================================================
CREATE TABLE public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_name TEXT NOT NULL UNIQUE,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank')),
  bank_name TEXT,
  account_number_masked TEXT,
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_financial_accounts_updated_at
  BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.transaction_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'income', 'operating_expense', 'loan_received', 'loan_repayment',
    'customer_payment', 'vendor_payment', 'bank_transfer', 'cash_transaction',
    'interest_payment', 'other'
  )),
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, transaction_type)
);

INSERT INTO public.transaction_categories (name, transaction_type, is_system)
VALUES
  ('Interior Project Advance', 'customer_payment', TRUE),
  ('Milestone Payment', 'customer_payment', TRUE),
  ('Final Project Settlement', 'income', TRUE),
  ('Design Consultation Fee', 'income', TRUE),
  ('Material & Hardware Purchase', 'operating_expense', TRUE),
  ('Site Labour & Subcontracting', 'operating_expense', TRUE),
  ('Workshop & Utilities', 'operating_expense', TRUE),
  ('Transport & Logistics', 'operating_expense', TRUE),
  ('Vendor / Supplier Settlement', 'vendor_payment', TRUE),
  ('Credit Facility Disbursement', 'loan_received', TRUE),
  ('Loan Principal Repayment', 'loan_repayment', TRUE),
  ('Loan Interest Expense', 'interest_payment', TRUE),
  ('Internal Bank/Cash Transfer', 'bank_transfer', TRUE),
  ('Petty Cash Movement', 'cash_transaction', TRUE),
  ('Miscellaneous', 'other', TRUE)
ON CONFLICT (name, transaction_type) DO NOTHING;

CREATE TABLE public.lenders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lender_code TEXT NOT NULL UNIQUE DEFAULT ('LND-' || LPAD(nextval('seq_lender_code')::TEXT, 4, '0')),
  company_name TEXT NOT NULL UNIQUE,
  contact_person TEXT,
  phone TEXT,
  opening_outstanding_balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (opening_outstanding_balance >= 0),
  current_outstanding_balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (current_outstanding_balance >= 0),
  credit_limit NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (interest_rate >= 0),
  due_date DATE,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_lenders_updated_at
  BEFORE UPDATE ON public.lenders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.account_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_code TEXT NOT NULL UNIQUE DEFAULT ('TXN-' || LPAD(nextval('seq_transaction_code')::TEXT, 5, '0')),
  transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'income', 'operating_expense', 'loan_received', 'loan_repayment',
    'customer_payment', 'vendor_payment', 'bank_transfer', 'cash_transaction',
    'interest_payment', 'other'
  )),
  direction TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow', 'transfer')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  category_id UUID REFERENCES public.transaction_categories(id) ON DELETE SET NULL,
  category_name TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  financial_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  destination_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  lender_id UUID REFERENCES public.lenders(id) ON DELETE RESTRICT,
  loan_id UUID,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  vendor_name TEXT,
  reference_number TEXT,
  notes TEXT,
  attachment_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key TEXT NOT NULL UNIQUE,
  is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_transaction_id UUID REFERENCES public.account_transactions(id) ON DELETE RESTRICT,
  reversal_reason TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_account_tx_date ON public.account_transactions(transaction_date DESC, created_at DESC);
CREATE INDEX idx_account_tx_type ON public.account_transactions(transaction_type);
CREATE INDEX idx_account_tx_lender ON public.account_transactions(lender_id) WHERE lender_id IS NOT NULL;
CREATE INDEX idx_account_tx_account ON public.account_transactions(financial_account_id);

CREATE TRIGGER trg_account_transactions_updated_at
  BEFORE UPDATE ON public.account_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lender_id UUID NOT NULL REFERENCES public.lenders(id) ON DELETE RESTRICT,
  principal_amount NUMERIC(14, 2) NOT NULL CHECK (principal_amount > 0),
  interest_rate NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (interest_rate >= 0),
  disbursement_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  linked_transaction_id UUID UNIQUE REFERENCES public.account_transactions(id) ON DELETE RESTRICT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.loan_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lender_id UUID NOT NULL REFERENCES public.lenders(id) ON DELETE RESTRICT,
  loan_id UUID REFERENCES public.loans(id) ON DELETE SET NULL,
  payment_type TEXT NOT NULL CHECK (payment_type IN ('principal', 'interest')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  reference_number TEXT,
  linked_transaction_id UUID UNIQUE REFERENCES public.account_transactions(id) ON DELETE RESTRICT,
  notes TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_loan_payments_lender ON public.loan_payments(lender_id, payment_date DESC);

ALTER TABLE public.account_transactions
  ADD CONSTRAINT fk_account_transactions_loan
  FOREIGN KEY (loan_id) REFERENCES public.loans(id) ON DELETE SET NULL;

-- ============================================================================
-- 7. NOTIFICATIONS, ACTIVITY LOGS & ATTACHMENTS
-- ============================================================================
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role TEXT CHECK (recipient_role IN ('owner', 'manager')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'employee_request', 'order', 'project_update', 'project_delay', 'financial', 'system'
  )),
  related_entity_type TEXT,
  related_entity_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_recipient ON public.notifications(recipient_id, recipient_role, is_read, created_at DESC);

CREATE TABLE public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT CHECK (actor_role IN ('owner', 'manager')),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_activity_logs_created ON public.activity_logs(created_at DESC);

CREATE TABLE public.attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT,
  file_size BIGINT,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_attachments_entity ON public.attachments(entity_type, entity_id);
