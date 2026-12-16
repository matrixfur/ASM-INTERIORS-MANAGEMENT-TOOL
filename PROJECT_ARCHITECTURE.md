# ASM INTERIORS – Project Architecture

## Frontend Architecture (`src/`)

- **UI Layer (`src/components/`, `src/features/`)**: Modular React + TypeScript pages separated by domain (`authentication`, `dashboard`, `managers`, `employees`, `employee-requests`, `salaries`, `orders`, `projects`, `accounts`, `lenders`, `reports`, `settings`).
- **Layout & Navigation (`src/components/layout/AppShell.tsx`)**: Role-aware sidebar rendering Owner Control Suite vs. permission-gated Manager Workspace, global search, notification center, and light/dark theme switcher.
- **State & Caching**:
  - `src/stores/authStore.ts` (Zustand): Auth session, active profile check, restrictive manager permission evaluator.
  - `src/stores/themeStore.ts` (Zustand): Persistent light/dark mode theme state.
  - TanStack React Query: Server-state caching & optimistic invalidation.
- **Service & Accounting Layer (`src/services/`, `src/lib/`)**:
  - All Supabase queries, RPC calls, Edge Function calls, and export generators live outside UI components.
  - `src/lib/financeAnalytics.ts`: Pure accounting logic separating Operating Profit, Cash Flow, Principal Repayments, and Interest Expense.
  - `src/hooks/useRealtimeSync.ts`: Subscribes to `postgres_changes` on `projects`, `project_updates`, `employee_requests`, `notifications`, `account_transactions`, and `lenders`.

## Backend Architecture (`supabase/`)

- **PostgreSQL + RLS (`supabase/migrations/`)**: Authoritative security, referential integrity, and atomic double-entry-style synchronization between Company Accounts and Lenders.
- **Edge Function (`supabase/functions/manage-manager-account/index.ts`)**: Uses `SUPABASE_SERVICE_ROLE_KEY` strictly on the server after verifying the caller's JWT belongs to an active `owner` profile. Handles manager creation, deactivation/reactivation (including Auth ban/unban), password resets, and safe deletion.
- **Storage (`asm-attachments`)**: Private bucket protected by active-user RLS policies for project update attachments, transaction receipts, and company logo uploads.
