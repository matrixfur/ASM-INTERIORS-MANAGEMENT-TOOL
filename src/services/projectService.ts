import { supabase } from "@/lib/supabase";
import type { Project, ProjectStatusStage, ProjectUpdate } from "@/types/database";

export async function listProjectStages(): Promise<ProjectStatusStage[]> {
  const { data, error } = await supabase
    .from("project_status_stages")
    .select("*")
    .order("sort_order", { ascending: true });

  if (error) throw error;
  return (data ?? []) as ProjectStatusStage[];
}

export async function createProjectStage(name: string, sortOrder: number, isTerminal = false) {
  const { data, error } = await supabase
    .from("project_status_stages")
    .insert({ name: name.trim(), sort_order: sortOrder, is_terminal: isTerminal })
    .select("*")
    .single();

  if (error) throw error;
  return data as ProjectStatusStage;
}

export async function listProjects(): Promise<Project[]> {
  const { data, error } = await supabase
    .from("projects")
    .select(
      `*,
      customer:customers(*),
      assigned_manager:profiles!projects_assigned_manager_id_fkey(id, full_name, email, manager_code),
      project_employees(employee_id, role_on_project, employee:employees(id, employee_code, full_name, designation))`
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as Project[];
}

export async function createOrderProject(
  payload: {
    customer_name: string;
    customer_phone: string;
    customer_email?: string;
    customer_address?: string;
    project_name: string;
    description?: string;
    order_date: string;
    start_date?: string;
    expected_completion_date?: string;
    duration_days?: number;
    budget: number;
    assigned_manager_id?: string;
    remarks?: string;
    employee_ids?: string[];
  },
  actorId: string,
  actorName: string
) {
  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .insert({
      full_name: payload.customer_name.trim(),
      phone: payload.customer_phone.trim(),
      email: payload.customer_email?.trim() || null,
      address: payload.customer_address?.trim() || null,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (custErr) throw custErr;

  const { data: project, error: projErr } = await supabase
    .from("projects")
    .insert({
      customer_id: customer.id,
      project_name: payload.project_name.trim(),
      description: payload.description?.trim() || null,
      order_date: payload.order_date,
      start_date: payload.start_date || null,
      expected_completion_date: payload.expected_completion_date || null,
      duration_days: payload.duration_days ?? null,
      budget: payload.budget,
      assigned_manager_id: payload.assigned_manager_id || actorId,
      current_status: "New Order",
      remarks: payload.remarks?.trim() || null,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (projErr) throw projErr;

  if (payload.employee_ids && payload.employee_ids.length > 0) {
    await supabase.from("project_employees").insert(
      payload.employee_ids.map((empId) => ({
        project_id: project.id,
        employee_id: empId,
        assigned_by: actorId,
      }))
    );
  }

  await supabase.from("project_updates").insert({
    project_id: project.id,
    previous_status: null,
    new_status: "New Order",
    updated_by: actorId,
    remarks: payload.remarks || "Order created",
  });

  await supabase.from("notifications").insert({
    recipient_role: "owner",
    title: `New Order: ${project.order_code}`,
    message: `${actorName} created order "${project.project_name}" for ${payload.customer_name}.`,
    category: "order",
    related_entity_type: "project",
    related_entity_id: project.id,
  });

  return project as Project;
}

export async function updateOrderProject(
  projectId: string,
  updates: Partial<
    Pick<
      Project,
      | "project_name"
      | "description"
      | "start_date"
      | "expected_completion_date"
      | "duration_days"
      | "budget"
      | "assigned_manager_id"
      | "remarks"
    >
  >
) {
  const { data, error } = await supabase
    .from("projects")
    .update(updates)
    .eq("id", projectId)
    .select("*")
    .single();

  if (error) throw error;
  return data as Project;
}

export async function setProjectEmployees(
  projectId: string,
  employeeIds: string[],
  actorId: string
) {
  const { error: delErr } = await supabase
    .from("project_employees")
    .delete()
    .eq("project_id", projectId);

  if (delErr) throw delErr;

  if (employeeIds.length > 0) {
    const { error: insErr } = await supabase.from("project_employees").insert(
      employeeIds.map((empId) => ({
        project_id: projectId,
        employee_id: empId,
        assigned_by: actorId,
      }))
    );
    if (insErr) throw insErr;
  }
}

export async function updateProjectStatus(
  projectId: string,
  newStatus: string,
  remarks?: string,
  attachmentUrls: string[] = [],
  options?: {
    progress_date?: string;
    progress_percent?: number;
    expected_completion_date?: string | null;
  }
): Promise<ProjectUpdate> {
  const { data, error } = await supabase.rpc("update_project_status_with_log", {
    p_project_id: projectId,
    p_new_status: newStatus,
    p_remarks: remarks || null,
    p_attachment_urls: attachmentUrls,
    p_progress_date: options?.progress_date || new Date().toISOString().slice(0, 10),
    p_progress_percent: options?.progress_percent ?? null,
    p_expected_completion_date: options?.expected_completion_date || null,
  });

  if (error) throw error;
  return data as ProjectUpdate;
}

export async function listProjectUpdates(projectId?: string): Promise<ProjectUpdate[]> {
  let query = supabase
    .from("project_updates")
    .select(
      "*, updater:profiles!project_updates_updated_by_fkey(id, full_name, role), project:projects(id, order_code, project_name)"
    )
    .order("created_at", { ascending: false });

  if (projectId) {
    query = query.eq("project_id", projectId);
  } else {
    query = query.limit(50);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ProjectUpdate[];
}
