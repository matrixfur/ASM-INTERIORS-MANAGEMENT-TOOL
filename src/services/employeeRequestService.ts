import { supabase } from "@/lib/supabase";
import type { EmployeeRequest } from "@/types/database";

export async function listEmployeeRequests(): Promise<EmployeeRequest[]> {
  const { data, error } = await supabase
    .from("employee_requests")
    .select(
      "*, requester:profiles!employee_requests_requested_by_fkey(id, full_name, email), target_employee:employees(id, employee_code, full_name)"
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as EmployeeRequest[];
}

export async function submitEmployeeAdditionRequest(
  payload: {
    employee_name: string;
    phone: string;
    designation: string;
    employment_type: "full_time" | "part_time" | "contract" | "daily_worker";
    salary_type: "daily" | "monthly";
    proposed_salary: number;
    joining_date: string;
    additional_info?: string;
    reason: string;
  },
  requesterId: string,
  requesterName: string
) {
  const { data, error } = await supabase
    .from("employee_requests")
    .insert({
      request_type: "addition",
      requested_by: requesterId,
      ...payload,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) throw error;

  await supabase.from("notifications").insert({
    recipient_role: "owner",
    title: "New Employee Addition Request",
    message: `${requesterName} requested to add ${payload.employee_name} (${payload.designation}).`,
    category: "employee_request",
    related_entity_type: "employee_request",
    related_entity_id: data.id,
  });

  return data;
}

export async function submitEmployeeDeletionRequest(
  payload: {
    target_employee_id: string;
    employee_name: string;
    reason: string;
  },
  requesterId: string,
  requesterName: string
) {
  const { data, error } = await supabase
    .from("employee_requests")
    .insert({
      request_type: "deletion",
      requested_by: requesterId,
      target_employee_id: payload.target_employee_id,
      employee_name: payload.employee_name,
      reason: payload.reason,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) throw error;

  await supabase.from("notifications").insert({
    recipient_role: "owner",
    title: "Employee Archival / Deletion Request",
    message: `${requesterName} requested removal of ${payload.employee_name}.`,
    category: "employee_request",
    related_entity_type: "employee_request",
    related_entity_id: data.id,
  });

  return data;
}

export async function reviewEmployeeRequest(
  requestId: string,
  decision: "approved" | "rejected",
  remarks?: string
) {
  const { data, error } = await supabase.rpc("review_employee_request", {
    p_request_id: requestId,
    p_decision: decision,
    p_remarks: remarks || null,
  });

  if (error) throw error;
  return data;
}
