import { supabase } from "./supabase";

export type Workspace = "customer" | "provider" | "admin";

/** Mirrors the web landing rule: admin, then provider, then customer. */
export async function resolveWorkspace(
  userId: string,
): Promise<{ workspace: Workspace; roles: string[] }> {
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  // A network failure must not read as "no roles": callers would route a signed-in user to login.
  if (error) throw error;
  const roles = (data ?? []).map((r) => r.role as string);
  const workspace: Workspace = roles.includes("admin")
    ? "admin"
    : roles.includes("provider")
      ? "provider"
      : "customer";
  return { workspace, roles };
}
