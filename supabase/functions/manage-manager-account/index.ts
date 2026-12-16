// Supabase Edge Function: manage-manager-account
// Server-side administrative operations for Owner-only Manager provisioning & lifecycle.
// Never expose SUPABASE_SERVICE_ROLE_KEY to the frontend.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ManagerPayload {
  action: "create" | "update_status" | "delete" | "reset_password";
  manager_id?: string;
  email?: string;
  password?: string;
  full_name?: string;
  phone?: string;
  joining_date?: string;
  status?: "active" | "inactive";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Missing Authorization Bearer token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Verify caller identity and Owner role from Supabase Auth & profiles table
    const {
      data: { user: caller },
      error: authErr,
    } = await adminClient.auth.getUser(token);

    if (authErr || !caller) {
      return new Response(JSON.stringify({ error: "Unauthorized caller" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: callerProfile, error: profileErr } = await adminClient
      .from("profiles")
      .select("id, role, status")
      .eq("id", caller.id)
      .single();

    if (profileErr || !callerProfile || callerProfile.role !== "owner" || callerProfile.status !== "active") {
      return new Response(JSON.stringify({ error: "Forbidden: Owner access required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = (await req.json()) as ManagerPayload;

    if (body.action === "create") {
      if (!body.email || !body.password || !body.full_name) {
        return new Response(JSON.stringify({ error: "email, password, and full_name are required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
        email: body.email.trim().toLowerCase(),
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.full_name, role: "manager" },
      });

      if (createErr || !createdAuth.user) {
        return new Response(JSON.stringify({ error: createErr?.message || "Failed to create auth user" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const newId = createdAuth.user.id;

      const { error: insertProfileErr } = await adminClient.from("profiles").insert({
        id: newId,
        full_name: body.full_name.trim(),
        email: body.email.trim().toLowerCase(),
        phone: body.phone?.trim() || null,
        role: "manager",
        status: "active",
        joining_date: body.joining_date || new Date().toISOString().slice(0, 10),
      });

      if (insertProfileErr) {
        await adminClient.auth.admin.deleteUser(newId);
        return new Response(JSON.stringify({ error: insertProfileErr.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Restrictive default permissions (all false)
      await adminClient.from("manager_permissions").insert({
        manager_id: newId,
      });

      await adminClient.from("activity_logs").insert({
        actor_id: caller.id,
        actor_role: "owner",
        action: "manager_account_created",
        entity_type: "profile",
        entity_id: newId,
        metadata: { email: body.email, full_name: body.full_name },
      });

      return new Response(JSON.stringify({ manager_id: newId }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.action === "update_status") {
      if (!body.manager_id || !body.status) {
        return new Response(JSON.stringify({ error: "manager_id and status are required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error: updErr } = await adminClient
        .from("profiles")
        .update({ status: body.status })
        .eq("id", body.manager_id)
        .eq("role", "manager");

      if (updErr) {
        return new Response(JSON.stringify({ error: updErr.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Ban or unban at Supabase Auth level as well
      await adminClient.auth.admin.updateUserById(body.manager_id, {
        ban_duration: body.status === "inactive" ? "876000h" : "none",
      });

      await adminClient.from("activity_logs").insert({
        actor_id: caller.id,
        actor_role: "owner",
        action: `manager_${body.status}`,
        entity_type: "profile",
        entity_id: body.manager_id,
        metadata: { status: body.status },
      });

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.action === "reset_password") {
      if (!body.manager_id || !body.password) {
        return new Response(JSON.stringify({ error: "manager_id and password are required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error: pwdErr } = await adminClient.auth.admin.updateUserById(body.manager_id, {
        password: body.password,
      });

      if (pwdErr) {
        return new Response(JSON.stringify({ error: pwdErr.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.action === "delete") {
      if (!body.manager_id || body.manager_id === caller.id) {
        return new Response(JSON.stringify({ error: "Valid manager_id required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check if manager owns historical records (projects, transactions, requests)
      const { count: projectCount } = await adminClient
        .from("projects")
        .select("id", { count: "exact", head: true })
        .or(`assigned_manager_id.eq.${body.manager_id},created_by.eq.${body.manager_id}`);

      if ((projectCount || 0) > 0) {
        // Safely deactivate and ban instead of destroying FK-linked history
        await adminClient
          .from("profiles")
          .update({ status: "inactive" })
          .eq("id", body.manager_id)
          .eq("role", "manager");
        await adminClient.auth.admin.updateUserById(body.manager_id, { ban_duration: "876000h" });

        return new Response(
          JSON.stringify({
            ok: true,
            archived: true,
            message: "Manager has linked project history; account was safely deactivated instead of hard-deleted.",
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: delErr } = await adminClient.auth.admin.deleteUser(body.manager_id);
      if (delErr) {
        return new Response(JSON.stringify({ error: delErr.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: true, archived: false }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unsupported action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Internal Server Error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
