-- ============================================================================
-- ASM INTERIORS – Business Management System
-- Migration 0002: Row Level Security (RLS), Role Guards & Storage Security
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'owner' AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_manager_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF public.is_owner() THEN
    RETURN TRUE;
  END IF;

  IF NOT public.is_active_user() THEN
    RETURN FALSE;
  END IF;

  SELECT CASE p_perm
    WHEN 'can_view_employees' THEN mp.can_view_employees
    WHEN 'can_submit_employee_requests' THEN mp.can_submit_employee_requests
    WHEN 'can_view_salaries' THEN (mp.can_view_salaries OR mp.can_manage_salaries)
    WHEN 'can_manage_salaries' THEN mp.can_manage_salaries
    WHEN 'can_create_projects' THEN mp.can_create_projects
    WHEN 'can_edit_projects' THEN mp.can_edit_projects
    WHEN 'can_view_projects' THEN (mp.can_view_projects OR mp.can_create_projects OR mp.can_edit_projects)
    WHEN 'can_assign_employees' THEN mp.can_assign_employees
    WHEN 'can_access_reports' THEN mp.can_access_reports
    ELSE FALSE
  END
  INTO v_allowed
  FROM public.manager_permissions mp
  WHERE mp.manager_id = auth.uid();

  RETURN COALESCE(v_allowed, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_owner()
  OR (
    public.has_manager_permission('can_view_projects')
    AND EXISTS (
      SELECT 1 FROM public.projects pr
      WHERE pr.id = p_project_id
        AND (pr.assigned_manager_id = auth.uid() OR pr.created_by = auth.uid())
    )
  );
$$;

-- Prevent non-owners from mutating their own role or status via profile updates
CREATE OR REPLACE FUNCTION public.guard_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_owner() THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Unauthorized: role cannot be modified';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Unauthorized: account status cannot be modified';
  END IF;

  IF NEW.manager_code IS DISTINCT FROM OLD.manager_code THEN
    RAISE EXCEPTION 'Unauthorized: manager_code cannot be modified';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_profile_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privilege_escalation();

-- Enable RLS across all tables
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_salary_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_deductions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_status_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lenders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

-- COMPANY SETTINGS
CREATE POLICY company_settings_select ON public.company_settings
  FOR SELECT USING (auth.role() = 'anon' OR public.is_active_user());
CREATE POLICY company_settings_owner_all ON public.company_settings
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- PROFILES
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT USING (public.is_owner() OR (id = auth.uid() AND public.is_active_user()));
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE USING (public.is_owner() OR (id = auth.uid() AND public.is_active_user()))
  WITH CHECK (public.is_owner() OR (id = auth.uid() AND public.is_active_user()));
CREATE POLICY profiles_owner_insert ON public.profiles
  FOR INSERT WITH CHECK (public.is_owner());
CREATE POLICY profiles_owner_delete ON public.profiles
  FOR DELETE USING (public.is_owner() AND id <> auth.uid());

-- MANAGER PERMISSIONS
CREATE POLICY manager_permissions_select ON public.manager_permissions
  FOR SELECT USING (public.is_owner() OR (manager_id = auth.uid() AND public.is_active_user()));
CREATE POLICY manager_permissions_owner_all ON public.manager_permissions
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- EMPLOYEES (Managers cannot directly insert/update/delete employees)
CREATE POLICY employees_select ON public.employees
  FOR SELECT USING (
    public.is_owner()
    OR (public.has_manager_permission('can_view_employees') AND deleted_at IS NULL)
  );
CREATE POLICY employees_owner_write ON public.employees
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- EMPLOYEE REQUESTS
CREATE POLICY employee_requests_select ON public.employee_requests
  FOR SELECT USING (
    public.is_owner()
    OR (requested_by = auth.uid() AND public.is_active_user())
  );
CREATE POLICY employee_requests_manager_insert ON public.employee_requests
  FOR INSERT WITH CHECK (
    public.is_owner()
    OR (
      public.has_manager_permission('can_submit_employee_requests')
      AND requested_by = auth.uid()
      AND status = 'pending'
    )
  );
CREATE POLICY employee_requests_owner_update ON public.employee_requests
  FOR UPDATE USING (public.is_owner()) WITH CHECK (public.is_owner());
CREATE POLICY employee_requests_owner_delete ON public.employee_requests
  FOR DELETE USING (public.is_owner());

-- SALARY TABLES
CREATE POLICY salary_settings_select ON public.employee_salary_settings
  FOR SELECT USING (public.is_owner() OR public.has_manager_permission('can_view_salaries'));
CREATE POLICY salary_settings_write ON public.employee_salary_settings
  FOR ALL USING (public.is_owner() OR public.has_manager_permission('can_manage_salaries'))
  WITH CHECK (public.is_owner() OR public.has_manager_permission('can_manage_salaries'));

CREATE POLICY salary_payments_select ON public.salary_payments
  FOR SELECT USING (public.is_owner() OR public.has_manager_permission('can_view_salaries'));
CREATE POLICY salary_payments_insert ON public.salary_payments
  FOR INSERT WITH CHECK (
    (public.is_owner() OR public.has_manager_permission('can_manage_salaries'))
    AND created_by = auth.uid()
  );
CREATE POLICY salary_payments_owner_manage ON public.salary_payments
  FOR DELETE USING (public.is_owner());

CREATE POLICY salary_advances_select ON public.salary_advances
  FOR SELECT USING (public.is_owner() OR public.has_manager_permission('can_view_salaries'));
CREATE POLICY salary_advances_write ON public.salary_advances
  FOR ALL USING (public.is_owner() OR public.has_manager_permission('can_manage_salaries'))
  WITH CHECK (public.is_owner() OR public.has_manager_permission('can_manage_salaries'));

CREATE POLICY salary_deductions_select ON public.salary_deductions
  FOR SELECT USING (public.is_owner() OR public.has_manager_permission('can_view_salaries'));
CREATE POLICY salary_deductions_write ON public.salary_deductions
  FOR ALL USING (public.is_owner() OR public.has_manager_permission('can_manage_salaries'))
  WITH CHECK (public.is_owner() OR public.has_manager_permission('can_manage_salaries'));

-- CUSTOMERS
CREATE POLICY customers_select ON public.customers
  FOR SELECT USING (
    public.is_owner()
    OR public.has_manager_permission('can_view_projects')
    OR public.has_manager_permission('can_create_projects')
  );
CREATE POLICY customers_insert ON public.customers
  FOR INSERT WITH CHECK (
    public.is_owner() OR public.has_manager_permission('can_create_projects')
  );
CREATE POLICY customers_update ON public.customers
  FOR UPDATE USING (
    public.is_owner() OR public.has_manager_permission('can_edit_projects')
  ) WITH CHECK (
    public.is_owner() OR public.has_manager_permission('can_edit_projects')
  );
CREATE POLICY customers_owner_delete ON public.customers
  FOR DELETE USING (public.is_owner());

-- PROJECT STATUS STAGES
CREATE POLICY stages_select ON public.project_status_stages
  FOR SELECT USING (public.is_active_user());
CREATE POLICY stages_owner_all ON public.project_status_stages
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- PROJECTS
CREATE POLICY projects_select ON public.projects
  FOR SELECT USING (public.can_access_project(id));
CREATE POLICY projects_insert ON public.projects
  FOR INSERT WITH CHECK (
    public.is_owner()
    OR (
      public.has_manager_permission('can_create_projects')
      AND created_by = auth.uid()
      AND (assigned_manager_id IS NULL OR assigned_manager_id = auth.uid())
    )
  );
CREATE POLICY projects_update ON public.projects
  FOR UPDATE USING (
    public.is_owner()
    OR (
      public.has_manager_permission('can_edit_projects')
      AND (assigned_manager_id = auth.uid() OR created_by = auth.uid())
    )
  ) WITH CHECK (
    public.is_owner()
    OR (
      public.has_manager_permission('can_edit_projects')
      AND (assigned_manager_id = auth.uid() OR created_by = auth.uid())
    )
  );
CREATE POLICY projects_owner_delete ON public.projects
  FOR DELETE USING (public.is_owner());

-- PROJECT EMPLOYEES
CREATE POLICY project_employees_select ON public.project_employees
  FOR SELECT USING (public.can_access_project(project_id));
CREATE POLICY project_employees_write ON public.project_employees
  FOR ALL USING (
    public.is_owner()
    OR (public.has_manager_permission('can_assign_employees') AND public.can_access_project(project_id))
  ) WITH CHECK (
    public.is_owner()
    OR (public.has_manager_permission('can_assign_employees') AND public.can_access_project(project_id))
  );

-- PROJECT UPDATES
CREATE POLICY project_updates_select ON public.project_updates
  FOR SELECT USING (public.can_access_project(project_id));
CREATE POLICY project_updates_insert ON public.project_updates
  FOR INSERT WITH CHECK (
    public.is_owner()
    OR (
      public.has_manager_permission('can_edit_projects')
      AND public.can_access_project(project_id)
      AND updated_by = auth.uid()
    )
  );

-- OWNER-ONLY FINANCIAL TABLES (Strict isolation from managers)
CREATE POLICY financial_accounts_owner_only ON public.financial_accounts
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY transaction_categories_owner_only ON public.transaction_categories
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY lenders_owner_only ON public.lenders
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY loans_owner_only ON public.loans
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY account_transactions_owner_only ON public.account_transactions
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY loan_payments_owner_only ON public.loan_payments
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- NOTIFICATIONS
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT USING (
    public.is_active_user()
    AND (
      recipient_id = auth.uid()
      OR (recipient_id IS NULL AND recipient_role = 'owner' AND public.is_owner())
      OR (recipient_id IS NULL AND recipient_role = 'manager' AND NOT public.is_owner())
    )
  );
CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE USING (
    public.is_active_user()
    AND (
      recipient_id = auth.uid()
      OR (recipient_id IS NULL AND recipient_role = 'owner' AND public.is_owner())
    )
  ) WITH CHECK (
    public.is_active_user()
    AND (
      recipient_id = auth.uid()
      OR (recipient_id IS NULL AND recipient_role = 'owner' AND public.is_owner())
    )
  );
CREATE POLICY notifications_insert ON public.notifications
  FOR INSERT WITH CHECK (public.is_active_user());

-- ACTIVITY LOGS
CREATE POLICY activity_logs_select ON public.activity_logs
  FOR SELECT USING (public.is_owner() OR actor_id = auth.uid());
CREATE POLICY activity_logs_insert ON public.activity_logs
  FOR INSERT WITH CHECK (public.is_active_user() AND actor_id = auth.uid());

-- ATTACHMENTS
CREATE POLICY attachments_select ON public.attachments
  FOR SELECT USING (public.is_active_user());
CREATE POLICY attachments_insert ON public.attachments
  FOR INSERT WITH CHECK (public.is_active_user() AND uploaded_by = auth.uid());
CREATE POLICY attachments_owner_delete ON public.attachments
  FOR DELETE USING (public.is_owner() OR uploaded_by = auth.uid());

-- STORAGE BUCKET & POLICIES
INSERT INTO storage.buckets (id, name, public)
VALUES ('asm-attachments', 'asm-attachments', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_asm_read ON storage.objects
  FOR SELECT USING (bucket_id = 'asm-attachments' AND public.is_active_user());

CREATE POLICY storage_asm_insert ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'asm-attachments' AND public.is_active_user());

CREATE POLICY storage_asm_delete ON storage.objects
  FOR DELETE USING (bucket_id = 'asm-attachments' AND public.is_owner());
