import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export const resetPasswordRequestSchema = z.object({
  email: z.string().email("Enter your account email"),
});

export const createManagerSchema = z.object({
  full_name: z.string().min(2, "Full name is required"),
  email: z.string().email("Valid email is required"),
  phone: z.string().optional(),
  joining_date: z.string().min(1, "Joining date is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const employeeSchema = z.object({
  full_name: z.string().min(2, "Employee name is required"),
  phone: z.string().min(7, "Valid phone number is required"),
  address: z.string().optional(),
  designation: z.string().min(2, "Designation is required"),
  joining_date: z.string().min(1, "Joining date is required"),
  employment_type: z.enum(["full_time", "part_time", "contract", "daily_worker"]),
  salary_type: z.enum(["daily", "monthly"]),
  salary_amount: z.coerce.number().min(0, "Salary amount cannot be negative"),
  status: z.enum(["active", "inactive"]),
  notes: z.string().optional(),
});

export const employeeAdditionRequestSchema = z.object({
  employee_name: z.string().min(2, "Employee name is required"),
  phone: z.string().min(7, "Phone number is required"),
  designation: z.string().min(2, "Designation is required"),
  employment_type: z.enum(["full_time", "part_time", "contract", "daily_worker"]),
  salary_type: z.enum(["daily", "monthly"]),
  proposed_salary: z.coerce.number().min(0, "Proposed salary must be non-negative"),
  joining_date: z.string().min(1, "Joining date is required"),
  additional_info: z.string().optional(),
  reason: z.string().min(4, "Provide a reason for adding this employee"),
});

export const employeeDeletionRequestSchema = z.object({
  target_employee_id: z.string().uuid("Select an employee"),
  reason: z.string().min(4, "Provide a clear reason for archival/deletion"),
});

export const salaryPaymentSchema = z.object({
  employee_id: z.string().uuid("Select an employee"),
  salary_month: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM format"),
  amount: z.coerce.number().positive("Salary amount must be greater than 0"),
  advance_deducted: z.coerce.number().min(0).default(0),
  additional_deductions: z.coerce.number().min(0).default(0),
  payment_date: z.string().min(1, "Payment date is required"),
  payment_method: z.enum(["cash", "bank_transfer", "upi", "cheque", "other"]),
  reference_number: z.string().optional(),
  remarks: z.string().optional(),
});

export const salaryAdvanceSchema = z.object({
  employee_id: z.string().uuid("Select an employee"),
  amount: z.coerce.number().positive("Advance amount must be greater than 0"),
  advance_date: z.string().min(1, "Advance date is required"),
  payment_method: z.enum(["cash", "bank_transfer", "upi", "cheque", "other"]),
  reference_number: z.string().optional(),
  remarks: z.string().optional(),
});

export const orderProjectSchema = z.object({
  customer_name: z.string().min(2, "Customer name is required"),
  customer_phone: z.string().min(7, "Customer phone is required"),
  customer_email: z.string().email().optional().or(z.literal("")),
  customer_address: z.string().optional(),
  project_name: z.string().min(2, "Project name is required"),
  description: z.string().optional(),
  order_date: z.string().min(1, "Order date is required"),
  start_date: z.string().optional(),
  expected_completion_date: z.string().min(1, "Project deadline is required"),
  duration_days: z.coerce.number().int().min(0).optional(),
  budget: z.coerce.number().min(0, "Budget cannot be negative"),
  assigned_manager_id: z.string().optional(),
  remarks: z.string().optional(),
});

export const financialAccountSchema = z.object({
  account_name: z.string().min(2, "Account name is required"),
  account_type: z.enum(["cash", "bank"]),
  bank_name: z.string().optional(),
  account_number_masked: z.string().optional(),
  opening_balance: z.coerce.number().min(0, "Opening balance cannot be negative"),
});

export const companyTransactionSchema = z.object({
  transaction_date: z.string().min(1, "Date is required"),
  transaction_type: z.enum([
    "income",
    "operating_expense",
    "loan_received",
    "loan_repayment",
    "customer_payment",
    "vendor_payment",
    "bank_transfer",
    "cash_transaction",
    "interest_payment",
    "other",
  ]),
  direction: z.enum(["inflow", "outflow", "transfer"]).optional(),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  description: z.string().min(2, "Description is required"),
  category_name: z.string().optional(),
  payment_method: z.enum(["cash", "bank_transfer", "upi", "cheque", "other"]),
  financial_account_id: z.string().uuid("Select a source financial account"),
  destination_account_id: z.string().optional(),
  lender_id: z.string().optional(),
  vendor_name: z.string().optional(),
  reference_number: z.string().optional(),
  notes: z.string().optional(),
});

export const lenderSchema = z.object({
  company_name: z.string().min(2, "Lender / credit company name is required"),
  contact_person: z.string().optional(),
  phone: z.string().optional(),
  opening_outstanding_balance: z.coerce.number().min(0),
  credit_limit: z.coerce.number().min(0),
  interest_rate: z.coerce.number().min(0),
  due_date: z.string().optional(),
  notes: z.string().optional(),
});
