// Deno types are available at runtime in Supabase Edge Functions
declare const Deno: {
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
  env: {
    get: (key: string) => string | undefined;
  };
};

import { corsHeaders } from "../_shared/cors.ts";
import { assertAdminCrudNetworkAccess, resolveAdminAuthContext } from "../_shared/admin/authorize.ts";
import { resolveClientIp } from "../_shared/admin/client-ip.ts";
// @ts-ignore: ESM module import is available at runtime in Deno
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type RequestBody = {
  operation: "select" | "insert" | "update" | "delete" | "rpc";
  table?: string;
  function_name?: string;
  conditions?: {
    select?: string;
    where?: Record<string, any>;
    order?: { column: string; ascending: boolean };
    limit?: number;
  };
  data?: Record<string, any>;
  updates?: Record<string, any>;
  rpc_params?: Record<string, any>;
};

const RESERVATION_USER_NAME_MAX_LENGTH = 50;
const RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH = 100;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isIsoDateTime(value: string): boolean {
  if (!ISO_DATETIME_REGEX.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function validateReservationPayload(payload: Record<string, unknown>, mode: "insert" | "update"): void {
  if (mode === "insert") {
    const userName = String(payload.user_name ?? "").trim();
    if (!userName) throw new Error("user_name is required");
    if (userName.length > RESERVATION_USER_NAME_MAX_LENGTH) {
      throw new Error(`user_name must be <= ${RESERVATION_USER_NAME_MAX_LENGTH} characters`);
    }

    const lineUserId = String(payload.line_user_id ?? "").trim();
    if (!lineUserId) throw new Error("line_user_id is required");

    const treatmentId = String(payload.treatment_id ?? "").trim();
    if (!isUuid(treatmentId)) throw new Error("treatment_id must be a UUID");

    const startAt = String(payload.start_at ?? "").trim();
    if (!isIsoDateTime(startAt)) throw new Error("start_at must be an ISO datetime");

    const via = String(payload.via ?? "admin").trim();
    if (via !== "web" && via !== "phone" && via !== "admin") {
      throw new Error("via must be one of web, phone, admin");
    }
  }

  if ("user_name" in payload) {
    const userName = String(payload.user_name ?? "").trim();
    if (!userName) throw new Error("user_name is required");
    if (userName.length > RESERVATION_USER_NAME_MAX_LENGTH) {
      throw new Error(`user_name must be <= ${RESERVATION_USER_NAME_MAX_LENGTH} characters`);
    }
  }
  if ("line_user_id" in payload) {
    const lineUserId = String(payload.line_user_id ?? "").trim();
    if (!lineUserId) throw new Error("line_user_id is required");
  }
  if ("line_display_name" in payload && payload.line_display_name != null) {
    const lineDisplayName = String(payload.line_display_name).trim();
    if (lineDisplayName.length > RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH) {
      throw new Error(`line_display_name must be <= ${RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH} characters`);
    }
  }
  if ("treatment_id" in payload) {
    const treatmentId = String(payload.treatment_id ?? "").trim();
    if (!isUuid(treatmentId)) throw new Error("treatment_id must be a UUID");
  }
  if ("start_at" in payload) {
    const startAt = String(payload.start_at ?? "").trim();
    if (!isIsoDateTime(startAt)) throw new Error("start_at must be an ISO datetime");
  }
  if ("via" in payload) {
    const via = String(payload.via ?? "").trim();
    if (via !== "web" && via !== "phone" && via !== "admin") {
      throw new Error("via must be one of web, phone, admin");
    }
  }
}

function validateLineUsersNameUpdate(updates: Record<string, unknown>): Record<string, string> {
  const keys = Object.keys(updates);
  if (keys.length !== 1 || keys[0] !== "name") {
    throw new Error("line_users updates are limited to name");
  }
  const name = String(updates.name ?? "").trim();
  if (!name) {
    throw new Error("name is required");
  }
  if (name.length > RESERVATION_USER_NAME_MAX_LENGTH) {
    throw new Error(`name must be <= ${RESERVATION_USER_NAME_MAX_LENGTH} characters`);
  }
  return { name };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    const payload = (await req.json()) as RequestBody;
    const { operation, table, function_name, conditions, data, updates, rpc_params } = payload;
    const includeDebugContext = Deno.env.get("ADMIN_DB_PROXY_DEBUG") === "1";
    const debugContext: Record<string, unknown> = {
      operation,
      table: table ?? null,
      function_name: function_name ?? null,
      has_authorization_header: !!req.headers.get("authorization"),
      x_current_shop_id: req.headers.get("x-current-shop-id")?.trim() || null,
      x_client_ip_present: !!req.headers.get("x-client-ip"),
      role_resolution_source: null,
      role_resolution_note: null,
      resolved_role: null,
      resolved_auth_user_id: null,
      resolved_jwt_user_id: null,
      fallback_admin_shop_users_count: null,
      fallback_header_shop_match_found: null,
      header_shop_query_error: null,
      fallback_active_query_error: null,
      admin_shop_users_diag_error: null,
      admin_shop_users_diag_rows: null as unknown[] | null,
    };
    console.log("[admin-db-proxy] Request:", JSON.stringify({ operation, table, function_name, hasConditions: !!conditions, hasUpdates: !!updates }));

    const { connectionIp, clientIp } = resolveClientIp(req);
    debugContext.client_ip = clientIp;
    if (connectionIp !== clientIp) {
      console.log("[admin-db-proxy] Using X-Client-IP for allowlist (connection IP is private):", {
        connectionIp,
        clientIp,
        hasXClientIp: !!req.headers.get("x-client-ip")?.trim(),
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
    }
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const auth = await resolveAdminAuthContext(supabase, req, clientIp, connectionIp, {
      includeDebugContext,
      debugContext,
    });

    const role = auth.role === "unauthorized" ? null : auth.role;
    const isManager = auth.isManager;
    const isStaff = auth.isStaff;
    const isUnauthorized = auth.isUnauthorized;
    const jwtUserId = auth.jwtUserId;
    const effectiveShopId = auth.effectiveShopId;
    const isIpInAllowlist = auth.isIpInAllowlist;

    const shopScopedTables = new Set([
      "reservations",
      "treatments",
      "staff",
      "business_days",
      "business_hours_overrides",
      "reservation_limit_overrides",
      "app_settings",
      "line_message_templates",
      "admin_shop_users",
    ]);

    const mergeShopWhere = (tname: string, where: Record<string, unknown> | undefined): Record<string, unknown> => {
      const w: Record<string, unknown> = { ...(where || {}) };
      if (shopScopedTables.has(tname)) {
        w.shop_id = effectiveShopId;
      }
      return w;
    };

    const mergeShopInsert = (tname: string, row: Record<string, unknown> | undefined): Record<string, unknown> => {
      const d: Record<string, unknown> = { ...(row || {}) };
      if (shopScopedTables.has(tname) && d.shop_id === undefined) {
        d.shop_id = effectiveShopId;
      }
      return d;
    };

    // Set session variables using PostgreSQL session variables
    // Note: This requires a custom function in PostgreSQL to set session variables
    // For now, we'll pass role information in the response and handle RLS in the Edge Function

    // Execute database operation based on role permissions
    let result: any;
    let error: any = null;

    // Tables without deleted_at column (physical delete only)
    const tablesWithoutDeletedAt = [
      "app_settings",
      "admin_allowed_ips",
      "treatments",
      "business_days",
      "business_hours_overrides",
      "reservation_limit_overrides",
      "customer_action_counters"
    ];

    try {
      switch (operation) {
        case "select":
          if (!table) {
            throw new Error("table is required for select operation");
          }

          assertAdminCrudNetworkAccess(auth, table);

          if (table === "admin_allowed_ips") {
            if (isUnauthorized) {
              throw new Error("Unauthorized");
            }
          } else {
            if (isUnauthorized) {
              throw new Error("Unauthorized");
            }
            if (
              isStaff &&
              !["reservations", "business_days", "business_hours_overrides", "reservation_limit_overrides", "admin_shop_users"].includes(table)
            ) {
              throw new Error(
                `Staff can only select from reservations, business_days, business_hours_overrides, reservation_limit_overrides, admin_shop_users tables. Attempted to access: ${table}`,
              );
            }
            if (!isManager && ["staff", "line_message_templates"].includes(table)) {
              throw new Error(`Only manager can access table: ${table}`);
            }
          }

          const baseSelectWhere: Record<string, any> = { ...(conditions?.where || {}) };
          if (table === "admin_shop_users" && jwtUserId && !isManager) {
            baseSelectWhere.user_id = jwtUserId;
          }
          const effectiveWhere: Record<string, any> = mergeShopWhere(table, baseSelectWhere) as Record<string, any>;
          
          let selectQuery = supabase.from(table).select(conditions?.select || "*");
          
          // Apply where conditions
          // Note: For tables without deleted_at, filter out deleted_at from where conditions

          if (Object.keys(effectiveWhere).length) {
            for (const [key, value] of Object.entries(effectiveWhere)) {
              // Skip deleted_at condition for tables that don't have this column
              if (key === "deleted_at" && tablesWithoutDeletedAt.includes(table)) {
                continue;
              }
              if (value === null) {
                selectQuery = selectQuery.is(key, null);
              } else if (Array.isArray(value)) {
                selectQuery = selectQuery.in(key, value);
              } else {
                selectQuery = selectQuery.eq(key, value);
              }
            }
          }
          
          // Apply order
          if (conditions?.order) {
            selectQuery = selectQuery.order(conditions.order.column, { 
              ascending: conditions.order.ascending 
            });
          }
          
          // Apply limit (default 1000 for list queries so we don't get a low server default)
          const selectLimit = conditions?.limit ?? 1000;
          selectQuery = selectQuery.limit(selectLimit);
          
          const { data: selectData, error: selectError } = await selectQuery;
          result = selectData;
          error = selectError;
          break;

        case "insert":
          if (!table || !data) {
            throw new Error("table and data are required for insert operation");
          }

          assertAdminCrudNetworkAccess(auth, table);

          if (isUnauthorized) {
            throw new Error("Unauthorized");
          }
          
          // Check permissions: staff can insert into reservations, business_days, and business_hours_overrides
          if (isStaff && !["reservations", "business_days", "business_hours_overrides"].includes(table)) {
            throw new Error("Staff can only insert into reservations, business_days, and business_hours_overrides tables");
          }

          if (!isManager && ["staff", "line_message_templates"].includes(table)) {
            throw new Error(`Only manager can insert into table: ${table}`);
          }

          const insertDataPayload = mergeShopInsert(table, { ...data }) as Record<string, any>;
          if (table === "reservations") {
            validateReservationPayload(insertDataPayload, "insert");
          }
          const { data: insertData, error: insertError } = await supabase
            .from(table)
            .insert(insertDataPayload)
            .select();
          result = insertData;
          error = insertError;
          break;

        case "update":
          if (!table || !updates) {
            throw new Error("table and updates are required for update operation");
          }

          assertAdminCrudNetworkAccess(auth, table);

          // admin_allowed_ips: 店内 IP のみ（ロールチェックはスキップ）
          if (table === "admin_allowed_ips") {
            // IP is in allowlist (assert above), allow update operation
          } else if (table === "line_users") {
            if (isUnauthorized) {
              throw new Error("Unauthorized");
            }
          } else {
            // For other tables, check authorization
            if (isUnauthorized) {
              throw new Error("Unauthorized");
            }
            
            // Check permissions: staff can update reservations, business_days, and business_hours_overrides
            if (isStaff && !["reservations", "business_days", "business_hours_overrides"].includes(table)) {
              throw new Error("Staff can only update reservations, business_days, and business_hours_overrides tables");
            }

            if (!isManager && ["staff", "line_message_templates"].includes(table)) {
              throw new Error(`Only manager can update table: ${table}`);
            }
          }
          
          // Remove deleted_at from updates if table doesn't have this column
          let filteredUpdates = { ...updates } as Record<string, unknown>;
          if (table === "line_users") {
            filteredUpdates = validateLineUsersNameUpdate(filteredUpdates);
          }
          if (table === "reservations") {
            validateReservationPayload(filteredUpdates, "update");
          }
          if (tablesWithoutDeletedAt.includes(table) && "deleted_at" in filteredUpdates) {
            delete filteredUpdates.deleted_at;
          }
          
          let updateQuery = supabase.from(table).update(filteredUpdates);
          
          // Apply where conditions
          // Note: For tables without deleted_at, filter out deleted_at from where conditions
          // conditions?.where should be a Record<string, any> object like { id: "..." }
          // Ensure conditions.where is an object, not a string or other type
          const updateWhere: Record<string, any> = {};
          if (conditions?.where && typeof conditions.where === "object" && !Array.isArray(conditions.where)) {
            Object.assign(updateWhere, conditions.where);
          }
          const mergedUpdateWhere = mergeShopWhere(table, updateWhere) as Record<string, any>;

          if (Object.keys(mergedUpdateWhere).length) {
            for (const [key, value] of Object.entries(mergedUpdateWhere)) {
              // Skip deleted_at condition for tables that don't have this column
              if (key === "deleted_at" && tablesWithoutDeletedAt.includes(table)) {
                continue;
              }
              if (value === null) {
                updateQuery = updateQuery.is(key, null);
              } else if (Array.isArray(value)) {
                updateQuery = updateQuery.in(key, value);
              } else {
                updateQuery = updateQuery.eq(key, value);
              }
            }
          }
          
          const { data: updateData, error: updateError } = await updateQuery.select();
          result = updateData;
          error = updateError;
          break;

        case "delete":
          if (!table) {
            throw new Error("table is required for delete operation");
          }

          assertAdminCrudNetworkAccess(auth, table);

          // admin_allowed_ips: 店内 IP のみ（ロールチェックはスキップ）
          if (table === "admin_allowed_ips") {
            // IP is in allowlist (assert above), allow delete operation
          } else {
            if (isUnauthorized) {
              throw new Error("Unauthorized");
            }
          }
          
          // Check permissions: staff can delete from reservations, business_days, and business_hours_overrides
          if (isStaff && !["reservations", "business_days", "business_hours_overrides"].includes(table)) {
            throw new Error("Staff can only delete from reservations, business_days, and business_hours_overrides tables");
          }

          // Manager-only tables for delete
          if (!isManager && ["staff", "line_message_templates"].includes(table)) {
            throw new Error(`Only manager can delete from table: ${table}`);
          }
          
          // Check if table has deleted_at column (for logical delete)
          // Logical delete tables: reservations, staff
          const tablesWithLogicalDelete = ["reservations", "staff"];
          const useLogicalDelete = tablesWithLogicalDelete.includes(table);
          
          // For tables without deleted_at, filter out deleted_at from where conditions
          let filteredWhere = conditions?.where;
          if (!useLogicalDelete && conditions?.where && "deleted_at" in conditions.where) {
            filteredWhere = { ...conditions.where };
            delete filteredWhere.deleted_at;
          }

          const mergedDeleteWhere = mergeShopWhere(
            table,
            filteredWhere && typeof filteredWhere === "object" && !Array.isArray(filteredWhere)
              ? (filteredWhere as Record<string, unknown>)
              : undefined,
          ) as Record<string, any>;

          // Special: deleting staff is manager-only and performs cascading cleanup
          if (table === "staff") {
            if (!isManager) {
              throw new Error("Only manager can delete staff");
            }
            const targetStaffId = mergedDeleteWhere?.id as string | undefined;
            if (!targetStaffId) {
              throw new Error("id is required for delete staff operation");
            }

            // Prevent deleting manager record
            const { data: staffRow, error: staffFetchError } = await supabase
              .from("staff")
              .select("id, role, deleted_at")
              .eq("id", targetStaffId)
              .eq("shop_id", effectiveShopId)
              .maybeSingle();
            if (staffFetchError) throw staffFetchError;
            if (!staffRow) {
              // idempotent
              result = [];
              error = null;
              break;
            }
            if ((staffRow as any).role === "manager") {
              throw new Error("manager staff cannot be deleted");
            }

            // 1) Physically delete related rows in business tables
            const deletes = [
              supabase.from("business_days").delete().eq("staff_id", targetStaffId).eq("shop_id", effectiveShopId),
              supabase.from("business_hours_overrides").delete().eq("staff_id", targetStaffId).eq("shop_id", effectiveShopId)
            ];
            for (const d of deletes) {
              const { error: delErr } = await d;
              if (delErr) throw delErr;
            }

            // 2) Logical delete staff (set deleted_at)
            const { data: delData, error: delErr } = await supabase
              .from("staff")
              .update({ deleted_at: new Date().toISOString() })
              .eq("id", targetStaffId)
              .eq("shop_id", effectiveShopId)
              .select();
            result = delData || [];
            error = delErr;
            break;
          }

          if (useLogicalDelete) {
            // For logical delete, use update instead
            let deleteQuery = supabase.from(table).update({ deleted_at: new Date().toISOString() });
            
            // Apply where conditions
            if (mergedDeleteWhere) {
              for (const [key, value] of Object.entries(mergedDeleteWhere)) {
                if (value === null) {
                  deleteQuery = deleteQuery.is(key, null);
                } else if (Array.isArray(value)) {
                  deleteQuery = deleteQuery.in(key, value);
                } else {
                  deleteQuery = deleteQuery.eq(key, value);
                }
              }
            }
            
            const { data: deleteData, error: deleteError } = await deleteQuery.select();
            result = deleteData;
            error = deleteError;
          } else {
            // For physical delete (business_days, business_hours_overrides)
            let deleteQuery = supabase.from(table).delete();
            
            // Apply where conditions (deleted_at is already filtered out above)
            if (mergedDeleteWhere) {
              for (const [key, value] of Object.entries(mergedDeleteWhere)) {
                if (value === null) {
                  deleteQuery = deleteQuery.is(key, null);
                } else if (Array.isArray(value)) {
                  deleteQuery = deleteQuery.in(key, value);
                } else {
                  deleteQuery = deleteQuery.eq(key, value);
                }
              }
            }
            
            const { data: deleteData, error: deleteError } = await deleteQuery.select();
            
            // For physical delete, if no rows were affected, it's not an error (idempotent)
            // Supabase returns an error if trying to delete non-existent rows, but we treat it as success
            if (deleteError) {
              // Check if error is about no rows being affected
              const errorMessage = deleteError.message || JSON.stringify(deleteError);
              if (errorMessage.includes("No rows") || errorMessage.includes("not found") || errorMessage.includes("PGRST116")) {
                // No rows to delete is fine - treat as success
                result = [];
                error = null;
              } else {
                result = deleteData;
                error = deleteError;
              }
            } else {
              result = deleteData || [];
              error = null;
            }
          }
          break;

        case "rpc":
          if (!function_name) {
            throw new Error("function_name is required for rpc operation");
          }

          assertAdminCrudNetworkAccess(auth);

          // Security: restrict RPC calls for non-manager actors.
          if (!isManager) {
            const allowedRpcForNonManager = [
              "verify_manager_name",
              "list_customers_cancel_count_at_least",
              "set_line_user_reservation_suspended",
            ];
            if (!allowedRpcForNonManager.includes(function_name)) {
              throw new Error(`Only manager can call RPC: ${function_name}`);
            }
          }

          try {
            const { data: rpcResult, error: rpcError } = await supabase.rpc(
              function_name,
              rpc_params || {},
            );
            if (rpcError) throw rpcError;
            result = rpcResult;
            error = null;
          } catch (rpcErr) {
            result = null;
            error = rpcErr;
          }
          break;

        default:
          throw new Error(`Unknown operation: ${operation}`);
      }
    } catch (opError) {
      error = opError;
    }

    if (error) {
      const errorMessage = error instanceof Error ? error.message : JSON.stringify(error);
      console.error("[admin-db-proxy] Database operation error:", errorMessage);
      console.error("[admin-db-proxy] Error details:", { operation, table, role, isUnauthorized, error });
      debugContext.resolved_role = role;
      if (isUnauthorized && !debugContext.role_resolution_source) {
        debugContext.role_resolution_source = "unresolved";
        debugContext.role_resolution_note = "role_could_not_be_resolved";
      }
      if (includeDebugContext) {
        try {
          console.error("[admin-db-proxy] DEBUG_CONTEXT:", JSON.stringify(debugContext));
        } catch {
          console.error("[admin-db-proxy] DEBUG_CONTEXT: <serialize_failed>");
        }
      }
      
      return new Response(
        JSON.stringify({ 
          ok: false, 
          error: errorMessage,
          role: role || "unauthorized",
          ...(includeDebugContext ? { debug_context: debugContext } : {})
        }),
        {
          status: 403,
          headers: { ...corsHeaders, "content-type": "application/json" }
        }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        data: result,
        role: role || "unauthorized",
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      }
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error("Error in admin-db-proxy:", message);
    return new Response(
      JSON.stringify({ ok: false, error: message }),
      {
        status: 500,
        headers: { ...corsHeaders, "content-type": "application/json" }
      }
    );
  }
});

