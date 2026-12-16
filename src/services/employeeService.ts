import { supabase } from "@/lib/supabase";
import type { DeletedEmployee, Employee } from "@/types/database";

export async function listEmployees(includeArchived = false): Promise<Employee[]> {
  let query = supabase.from("employees").select("*").order("created_at", { ascending: false });
  if (!includeArchived) {
    query = query.is("deleted_at", null);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Employee[];
}

export async function createEmployee(
  payload: Omit<Employee, "id" | "employee_code" | "deleted_at" | "created_by" | "created_at" | "updated_at">,
  actorId: string
): Promise<Employee> {
  const { data, error } = await supabase
    .from("employees")
    .insert({
      ...payload,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (error) throw error;

  // Automatically create matching salary account settings
  await supabase.from("employee_salary_settings").upsert(
    {
      employee_id: data.id,
      salary_type: payload.salary_type,
      base_rate: payload.salary_amount,
      effective_from: payload.joining_date,
      updated_by: actorId,
    },
    { onConflict: "employee_id" }
  );

  return data as Employee;
}

export async function updateEmployee(
  employeeId: string,
  payload: Partial<
    Pick<
      Employee,
      | "full_name"
      | "phone"
      | "address"
      | "designation"
      | "joining_date"
      | "employment_type"
      | "salary_type"
      | "salary_amount"
      | "status"
      | "notes"
    >
  >,
  actorId: string
): Promise<Employee> {
  const { data, error } = await supabase
    .from("employees")
    .update(payload)
    .eq("id", employeeId)
    .select("*")
    .single();

  if (error) throw error;

  if (payload.salary_type || payload.salary_amount !== undefined) {
    await supabase
      .from("employee_salary_settings")
      .update({
        ...(payload.salary_type ? { salary_type: payload.salary_type } : {}),
        ...(payload.salary_amount !== undefined ? { base_rate: payload.salary_amount } : {}),
        updated_by: actorId,
      })
      .eq("employee_id", employeeId);
  }

  return data as Employee;
}

export async function softDeleteEmployee(employeeId: string) {
  const { error } = await supabase
    .from("employees")
    .update({
      status: "archived",
      deleted_at: new Date().toISOString(),
    })
    .eq("id", employeeId);

  if (error) throw error;
}

export async function permanentlyDeleteEmployee(employeeId: string, reason?: string) {
  const { data, error } = await supabase.rpc("permanently_delete_employee", {
    p_employee_id: employeeId,
    p_reason: reason?.trim() || null,
  });

  if (error) throw error;
  return data as DeletedEmployee;
}

export async function listDeletedEmployees(): Promise<DeletedEmployee[]> {
  const { data, error } = await supabase
    .from("deleted_employees")
    .select("*")
    .order("deleted_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as DeletedEmployee[];
}

export async function fetchEmployeeHistory(employeeId: string) {
  const [projectsRes, salaryRes, advancesRes] = await Promise.all([
    supabase
      .from("project_employees")
      .select("id, role_on_project, created_at, project:projects(id, order_code, project_name, current_status)")
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false }),
    supabase
      .from("salary_payments")
      .select("*")
      .eq("employee_id", employeeId)
      .order("payment_date", { ascending: false })
      .limit(12),
    supabase
      .from("salary_advances")
      .select("*")
      .eq("employee_id", employeeId)
      .order("advance_date", { ascending: false })
      .limit(12),
  ]);

  return {
    projects: projectsRes.data ?? [],
    salaryPayments: salaryRes.data ?? [],
    salaryAdvances: advancesRes.data ?? [],
  };
}
