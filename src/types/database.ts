export type UserRole = "owner" | "manager";
export type AccountStatus = "active" | "inactive";
export type EmploymentType = "full_time" | "part_time" | "contract" | "daily_worker";
export type SalaryType = "daily" | "monthly";
export type EmployeeStatus = "active" | "inactive" | "archived";
export type RequestType = "addition" | "deletion";
export type RequestStatus = "pending" | "approved" | "rejected";
export type PaymentMethod = "cash" | "bank_transfer" | "upi" | "cheque" | "other";
export type FinancialAccountType = "cash" | "bank";
export type TransactionType =
  | "income"
  | "operating_expense"
  | "loan_received"
  | "loan_repayment"
  | "customer_payment"
  | "vendor_payment"
  | "bank_transfer"
  | "cash_transaction"
  | "interest_payment"
  | "other";

export interface Profile {
  id: string;
  manager_code: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: AccountStatus;
  joining_date: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface ManagerPermissions {
  manager_id: string;
  can_view_employees: boolean;
  can_submit_employee_requests: boolean;
  can_view_salaries: boolean;
  can_manage_salaries: boolean;
  can_create_projects: boolean;
  can_edit_projects: boolean;
  can_view_projects: boolean;
  can_assign_employees: boolean;
  can_access_reports: boolean;
  can_view_attendance: boolean;
  can_mark_attendance: boolean;
  updated_at: string;
}

export type ShiftMultiplier = number;
export type AttendanceBranch = "main" | "pollachi";

export interface EmployeeAttendance {
  id: string;
  employee_id: string;
  attendance_date: string;
  salary_month: string;
  shift_multiplier: ShiftMultiplier;
  daily_rate_snapshot: number;
  earned_amount: number;
  branch?: AttendanceBranch;
  project_id: string | null;
  notes: string | null;
  marked_by: string;
  created_at: string;
  updated_at: string;
  employee?: Pick<Employee, "id" | "employee_code" | "full_name" | "designation" | "salary_type" | "salary_amount"> | null;
  project?: { id: string; order_code: string; project_name: string } | null;
}

export interface ManagerWithPermissions extends Profile {
  manager_permissions: ManagerPermissions | null;
}

export interface Employee {
  id: string;
  employee_code: string;
  full_name: string;
  phone: string;
  address: string | null;
  designation: string;
  joining_date: string;
  employment_type: EmploymentType;
  salary_type: SalaryType;
  salary_amount: number;
  status: EmployeeStatus;
  notes: string | null;
  deleted_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeRequest {
  id: string;
  request_type: RequestType;
  requested_by: string;
  target_employee_id: string | null;
  employee_name: string;
  phone: string | null;
  designation: string | null;
  employment_type: EmploymentType | null;
  salary_type: SalaryType | null;
  proposed_salary: number | null;
  joining_date: string | null;
  additional_info: string | null;
  reason: string;
  status: RequestStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_remarks: string | null;
  created_at: string;
  updated_at: string;
  requester?: Pick<Profile, "id" | "full_name" | "email"> | null;
  target_employee?: Pick<Employee, "id" | "employee_code" | "full_name"> | null;
}

export interface EmployeeSalarySetting {
  id: string;
  employee_id: string;
  salary_type: SalaryType;
  base_rate: number;
  overtime_rate: number;
  effective_from: string;
  notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SalaryPayment {
  id: string;
  employee_id: string;
  salary_month: string;
  amount: number;
  advance_deducted: number;
  additional_deductions: number;
  net_paid: number;
  payment_date: string;
  payment_method: PaymentMethod;
  reference_number: string | null;
  idempotency_key: string;
  remarks: string | null;
  pay_period_type: "weekly" | "monthly" | "custom";
  period_start: string | null;
  period_end: string | null;
  expected_salary: number;
  overpaid_to_advance: number;
  created_by: string;
  created_at: string;
}

export interface SalaryAdvanceRepayment {
  id: string;
  employee_id: string;
  amount: number;
  repayment_date: string;
  payment_method: PaymentMethod;
  reference_number: string | null;
  remarks: string | null;
  created_by: string;
  created_at: string;
}

export interface DeletedEmployee {
  id: string;
  original_employee_id: string;
  employee_code: string;
  full_name: string;
  phone: string;
  address: string | null;
  designation: string;
  joining_date: string;
  employment_type: EmploymentType;
  salary_type: SalaryType;
  salary_amount: number;
  notes: string | null;
  deletion_reason: string | null;
  total_shifts_worked: number;
  total_salary_paid: number;
  total_advances_taken: number;
  outstanding_advance_at_deletion: number;
  attendance_history: EmployeeAttendance[];
  salary_payments_history: SalaryPayment[];
  salary_advances_history: SalaryAdvance[];
  salary_deductions_history: SalaryDeduction[];
  projects_history: Array<{
    project_id: string;
    order_code: string;
    project_name: string;
    current_status: string;
    role_on_project: string | null;
    assigned_at: string;
  }>;
  deleted_by: string | null;
  deleted_at: string;
}

export interface SalaryAdvance {
  id: string;
  employee_id: string;
  amount: number;
  remaining_amount: number;
  advance_date: string;
  payment_method: PaymentMethod;
  reference_number: string | null;
  remarks: string | null;
  linked_transaction_id?: string | null;
  created_by: string;
  created_at: string;
}

export interface SalaryDeduction {
  id: string;
  employee_id: string;
  salary_month: string;
  amount: number;
  reason: string;
  deduction_date: string;
  created_by: string;
  created_at: string;
}

export interface Customer {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectStatusStage {
  id: string;
  name: string;
  sort_order: number;
  is_terminal: boolean;
  color_token: string;
  created_at: string;
}

export interface Project {
  id: string;
  order_code: string;
  customer_id: string;
  project_name: string;
  description: string | null;
  order_date: string;
  start_date: string | null;
  expected_completion_date: string | null;
  actual_completion_date: string | null;
  duration_days: number | null;
  budget: number;
  assigned_manager_id: string | null;
  current_status: string;
  progress_percent?: number;
  remarks: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  customer?: Customer | null;
  assigned_manager?: Pick<Profile, "id" | "full_name" | "email" | "manager_code"> | null;
  project_employees?: Array<{
    employee_id: string;
    role_on_project: string | null;
    employee: Pick<Employee, "id" | "employee_code" | "full_name" | "designation"> | null;
  }>;
}

export interface ProjectUpdate {
  id: string;
  project_id: string;
  previous_status: string | null;
  new_status: string;
  updated_by: string;
  remarks: string | null;
  attachment_urls: string[];
  progress_date?: string;
  progress_percent?: number | null;
  created_at: string;
  updater?: Pick<Profile, "id" | "full_name" | "role"> | null;
  project?: Pick<Project, "id" | "order_code" | "project_name"> | null;
}

export interface FinancialAccount {
  id: string;
  account_name: string;
  account_type: FinancialAccountType;
  bank_name: string | null;
  account_number_masked: string | null;
  opening_balance: number;
  current_balance: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransactionCategory {
  id: string;
  name: string;
  transaction_type: TransactionType;
  is_system: boolean;
  created_at: string;
}

export interface AccountTransaction {
  id: string;
  transaction_code: string;
  transaction_date: string;
  transaction_type: TransactionType;
  direction: "inflow" | "outflow" | "transfer";
  amount: number;
  description: string;
  category_id: string | null;
  category_name: string | null;
  payment_method: PaymentMethod;
  financial_account_id: string;
  destination_account_id: string | null;
  lender_id: string | null;
  loan_id: string | null;
  customer_id: string | null;
  vendor_name: string | null;
  reference_number: string | null;
  notes: string | null;
  attachment_urls: string[];
  idempotency_key: string;
  is_reversed: boolean;
  reversed_transaction_id: string | null;
  reversal_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  financial_account?: Pick<FinancialAccount, "id" | "account_name" | "account_type"> | null;
  lender?: Pick<Lender, "id" | "lender_code" | "company_name"> | null;
}

export interface Lender {
  id: string;
  lender_code: string;
  company_name: string;
  contact_person: string | null;
  phone: string | null;
  opening_outstanding_balance: number;
  current_outstanding_balance: number;
  credit_limit: number;
  interest_rate: number;
  due_date: string | null;
  notes: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Loan {
  id: string;
  lender_id: string;
  principal_amount: number;
  interest_rate: number;
  disbursement_date: string;
  due_date: string | null;
  linked_transaction_id: string | null;
  product_name?: string | null;
  quantity?: number | null;
  unit?: string | null;
  rate_per_unit?: number | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface LoanPayment {
  id: string;
  lender_id: string;
  loan_id: string | null;
  payment_type: "principal" | "interest";
  amount: number;
  payment_date: string;
  payment_method: PaymentMethod;
  reference_number: string | null;
  linked_transaction_id: string | null;
  notes: string | null;
  idempotency_key: string;
  created_by: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  recipient_id: string | null;
  recipient_role: UserRole | null;
  title: string;
  message: string;
  category:
    | "employee_request"
    | "order"
    | "project_update"
    | "project_delay"
    | "financial"
    | "system";
  related_entity_type: string | null;
  related_entity_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  actor_id: string | null;
  actor_role: UserRole | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  actor?: Pick<Profile, "id" | "full_name" | "email" | "role"> | null;
}

export interface CompanySettings {
  id: string;
  company_name: string;
  app_name: string;
  logo_url: string | null;
  currency_code: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  gst_number: string | null;
  updated_at: string;
}
