import { readWithRetry } from "@shared/query/readPolicy";
import { supabase } from "./supabase";

export type Workspace = "customer" | "provider" | "admin";

/** Mirrors the web landing rule: admin, then provider, then customer. */
export async function resolveWorkspace(
  userId: string,
): Promise<{ workspace: Workspace; roles: string[] }> {
  const { data, error } = await readWithRetry(() =>
    supabase.from("user_roles").select("role").eq("user_id", userId),
  );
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

export type WorkspaceStack = "customer" | "provider";

/** Where each workspace starts: customer home, provider dashboard, or the admin web notice. */
export const WORKSPACE_HOME = {
  customer: "/home",
  provider: "/dashboard",
  admin: "/workspace-on-web",
} as const;

/**
 * One account, one role (Product Owner rule): a customer screen is only for a
 * customer account and a provider screen only for a provider account. Returns
 * where to send an account that opened the other role's stack (by a link, a
 * notification or the back stack), or null when it belongs there.
 */
export function stackRedirect(
  stack: WorkspaceStack,
  workspace: Workspace,
): (typeof WORKSPACE_HOME)[Workspace] | null {
  return workspace === stack ? null : WORKSPACE_HOME[workspace];
}
