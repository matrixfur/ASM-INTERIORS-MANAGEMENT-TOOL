# ASM INTERIORS – Database Schema & Security Architecture

All database objects live in `supabase/migrations/`:
- `0001_initial_schema.sql` — Tables, sequences, constraints, indexes, triggers, and seed lookup data.
- `0002_rls_and_security.sql` — Security helper functions, privilege-escalation guards, RLS policies, and Storage policies.
- `0003_business_rpcs.sql` — Atomic `SECURITY DEFINER` RPCs and `supabase_realtime` publication setup.
- `0004_employee_shifts.sql` — Shift-based employee attendance (`0, 1, 1.5, 2, 2.5, 3`), Manager attendance permissions, and `upsert_employee_attendance` RPC.
- `0005_weekly_payroll_advances_archive.sql` — Flexible shift editing (`0..10`), weekend weekly payroll columns, `salary_advance_repayments` + `settle_employee_advance` RPC, overpayment-to-advance auto-conversion in `record_salary_payment`, and `deleted_employees` + `permanently_delete_employee` archive RPC.
- `0006_simplified_accounts_lenders.sql` — Simplified Cash/UPI Income & Expense RPCs (`ensure_mode_account`, `record_simple_account_entry`, `update_simple_account_entry`) and Lender Company payment & edit synchronization (`record_lender_payment`, `update_lender_payment`, `update_lender_company`).
- `0007_delete_account_entry.sql` — Safe atomic `delete_account_entry` RPC that restores Cash/UPI balances and keeps linked Lender balances synchronized when an account entry is deleted.
- `0008_businesses_projects_pollachi.sql` — Businesses Purchase ledger RPCs (`record_business_purchase`, `update_business_purchase`, `delete_business_purchase`, `delete_business_payment`), Interior Project daily progress & percentage/deadline tracking (`progress_percent`, `progress_date`), and Attendance `branch` (`main` | `pollachi`) tracking.
- `0009_salary_expense_sync.sql` — Automatically posts paid salary (`record_salary_payment`) to Company Accounts → Expenses (`operating_expense` in Cash or UPI) and links `salary_payments.linked_transaction_id`.
- `0010_business_purchase_calculator.sql` — Adds `product_name`, `quantity`, `unit`, and `rate_per_unit` to `public.loans` and updates Business Purchase RPCs.
- `0011_manage_labour_advances.sql` — Adds `record_salary_advance` (auto-syncing standalone advances to Accounts Expenses), `update_salary_advance`, `delete_salary_advance`, and `delete_salary_advance_repayment`.
- `0012_delete_salary_and_advance_history.sql` — Adds `delete_salary_payment` and `clear_employee_advance_history` with atomic balance & Accounts restoration.

## Core Tables & Relationships

### Identity & Access Control
- `profiles` (`id` PK/FK `auth.users`, `manager_code`, `full_name`, `email`, `phone`, `role` `owner|manager`, `status` `active|inactive`, `joining_date`)
- `manager_permissions` (`manager_id` PK/FK `profiles.id`, 9 boolean flags defaulting to `false`)
- `company_settings` (ASM INTERIORS branding, logo URL, contact details)

### Workforce & Salary Accounts
- `employees` (`id`, `employee_code`, `full_name`, `phone`, `address`, `designation`, `joining_date`, `employment_type`, `salary_type`, `salary_amount`, `status`, `deleted_at`)
- `employee_requests` (`request_type` `addition|deletion`, `requested_by`, `target_employee_id`, `status` `pending|approved|rejected`, `reviewed_by`, `rejection_remarks`)
- `employee_salary_settings` (1:1 per employee: `salary_type`, `base_rate`, `overtime_rate`, `effective_from`)
- `salary_payments` (`employee_id`, `salary_month`, `amount`, `advance_deducted`, `additional_deductions`, `net_paid`, `idempotency_key` UNIQUE)
- `salary_advances` (`employee_id`, `amount`, `remaining_amount`, `advance_date`, `payment_method`)
- `salary_deductions` (`employee_id`, `salary_month`, `amount`, `reason`)

### Orders & Project Tracking
- `customers` (`full_name`, `phone`, `email`, `address`)
- `project_status_stages` (7 default stages + Owner-extensible stages)
- `projects` (`order_code`, `customer_id`, `project_name`, `order_date`, `start_date`, `expected_completion_date`, `actual_completion_date`, `budget`, `assigned_manager_id`, `current_status`)
- `project_employees` (`project_id`, `employee_id`, UNIQUE `(project_id, employee_id)`)
- `project_updates` (`project_id`, `previous_status`, `new_status`, `updated_by`, `remarks`, `attachment_urls`)

### Financials & Lenders (Owner-Only)
- `financial_accounts` (`account_name`, `account_type` `cash|bank`, `opening_balance`, `current_balance`)
- `transaction_categories` (`name`, `transaction_type`)
- `lenders` (`lender_code`, `company_name`, `opening_outstanding_balance`, `current_outstanding_balance`, `credit_limit`, `interest_rate`, `due_date`)
- `account_transactions` (`transaction_code`, `transaction_date`, `transaction_type`, `direction`, `amount`, `financial_account_id`, `destination_account_id`, `lender_id`, `loan_id`, `idempotency_key` UNIQUE, `is_reversed`, `reversed_transaction_id`)
- `loans` (`lender_id`, `principal_amount`, `disbursement_date`, `linked_transaction_id` UNIQUE)
- `loan_payments` (`lender_id`, `loan_id`, `payment_type` `principal|interest`, `amount`, `linked_transaction_id` UNIQUE, `idempotency_key` UNIQUE)

### Audit & Notifications
- `notifications`, `activity_logs`, `attachments`

## Atomic Database RPC Functions

1. `review_employee_request(p_request_id, p_decision, p_remarks)` — Owner-only atomic approval that creates an active employee + salary settings (on `addition`) or archives the employee (`deleted_at = NOW()` on `deletion`).
2. `record_salary_payment(...)` — Enforces idempotency, prevents duplicate monthly salary payments for the same employee & month, and deducts open advances FIFO.
3. `update_project_status_with_log(...)` — Validates project access, updates status/completion date, logs `project_updates` & `activity_logs`, and notifies the Owner.
4. `record_company_transaction(...)` — Owner-only atomic ledger posting with idempotency protection; adjusts cash/bank balances and automatically creates `loans` or `loan_payments` and updates `lenders.current_outstanding_balance`.
5. `reverse_company_transaction(p_transaction_id, p_reason)` — Owner-only immutable reversal that creates a compensating entry and reverses account & lender balance changes.

## Row Level Security (RLS)

- Enabled on all 23 public tables and `storage.objects` (`asm-attachments` bucket).
- `is_owner()` and `is_active_user()` block deactivated accounts at the database layer.
- `trg_guard_profile_escalation` prevents non-owners from mutating `role`, `status`, or `manager_code`.
- `financial_accounts`, `account_transactions`, `lenders`, `loans`, `loan_payments`, and `transaction_categories` allow **Owner access only**.
- Managers can read/update only their assigned/created projects (`can_access_project`), submit employee requests, and view/manage salaries only when explicitly granted permission.
