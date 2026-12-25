import { randomBytes } from "node:crypto";
import { withRequiredPasswordCharacters } from "@/lib/auth/passwordRule";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { AccountDeletionCheck, StoragePathRef } from "@/lib/account/accountDeletion.types";

export type { AccountDeletionCheck, StoragePathRef } from "@/lib/account/accountDeletion.types";

type AdminAuthClient = {
  auth: {
    admin: {
      updateUserById: (
        id: string,
        attrs: Record<string, unknown>,
      ) => Promise<{ error: { message: string } | null }>;
    };
  };
};

type ServiceSupabase = SupabaseClient<Database> & {
  storage: {
    from: (bucket: string) => {
      remove: (paths: string[]) => Promise<{ error: { message: string } | null }>;
    };
  };
};

export function parseAnonymizeStoragePaths(payload: unknown): StoragePathRef[] {
  if (!payload || typeof payload !== "object") return [];
  const raw = (payload as { storage_paths?: unknown }).storage_paths;
  if (!Array.isArray(raw)) return [];
  const out: StoragePathRef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const bucket = (item as { bucket?: unknown }).bucket;
    const path = (item as { path?: unknown }).path;
    if (typeof bucket === "string" && typeof path === "string" && bucket && path) {
      out.push({ bucket, path });
    }
  }
  return out;
}

const PROVIDER_BUCKETS = ["provider-documents", "provider-credentials"];

/**
 * Second check before the service role removes anything: a profile photo must be
 * in the person's own folder, a provider file in their own provider folder.
 * Any other path is skipped and the deletion goes on.
 */
export async function keepOwnStoragePaths(
  supabaseAdmin: SupabaseClient<Database>,
  userId: string,
  paths: StoragePathRef[],
): Promise<StoragePathRef[]> {
  let providerIds: string[] = [];
  if (paths.some(({ bucket }) => PROVIDER_BUCKETS.includes(bucket))) {
    const { data, error } = await supabaseAdmin
      .from("providers")
      .select("id")
      .eq("profile_id", userId);
    if (error) throw error;
    providerIds = (data ?? []).map((row) => row.id);
  }

  const own = paths.filter(({ bucket, path }) => {
    const [folder, ...rest] = path.split("/");
    if (rest.length === 0 || rest.some((part) => part === "" || part === "." || part === "..")) {
      return false;
    }
    if (bucket === "avatars") return folder === userId;
    return PROVIDER_BUCKETS.includes(bucket) && providerIds.includes(folder);
  });
  if (own.length < paths.length) {
    console.error("[account.delete] skipped storage paths:", paths.length - own.length);
  }
  return own;
}

export async function removeAnonymizedStorageObjects(
  supabaseAdmin: ServiceSupabase,
  paths: StoragePathRef[],
): Promise<void> {
  const byBucket = new Map<string, string[]>();
  for (const { bucket, path } of paths) {
    const list = byBucket.get(bucket) ?? [];
    list.push(path);
    byBucket.set(bucket, list);
  }
  for (const [bucket, bucketPaths] of byBucket) {
    const { error } = await supabaseAdmin.storage.from(bucket).remove(bucketPaths);
    if (error) throw error;
  }
}

export async function userHasAdminRole(
  supabaseAdmin: SupabaseClient<Database>,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

export async function finalizeDeletedAuthUser(
  supabaseAdmin: AdminAuthClient,
  userId: string,
): Promise<void> {
  const password = withRequiredPasswordCharacters(randomBytes(32).toString("base64url"));
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    email: `deleted-${userId}@famio.local`,
    phone: "",
    password,
    ban_duration: "876000h",
    email_confirm: true,
  });
  if (error) throw error;
}

const BLOCKED_REASONS = [
  "active_bookings",
  "unpaid_balance",
  "funds_owed_to_user",
  "under_review",
] as const;

/** The API answer for a reason account_deletion_check gives. */
function blockedDeletion(reason = "not_authenticated") {
  if (reason === "not_authenticated") {
    return { ok: false as const, error: "unauthorized", status: 401 };
  }
  if (reason === "admin") {
    return { ok: false as const, error: "admin_not_allowed", status: 403 };
  }
  const known = BLOCKED_REASONS.some((item) => item === reason);
  return { ok: false as const, error: known ? reason : "deletion_blocked", status: 409 };
}

export async function runAccountDeletion(params: {
  supabaseUser: SupabaseClient<Database>;
  supabaseAdmin: ServiceSupabase & AdminAuthClient;
  userId: string;
  confirmWalletForfeit?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (await userHasAdminRole(params.supabaseAdmin, params.userId)) {
    return { ok: false, error: "admin_not_allowed", status: 403 };
  }

  const { data: checkRaw, error: checkError } =
    await params.supabaseUser.rpc("account_deletion_check");
  if (checkError) {
    console.error("[account.delete] eligibility check failed");
    return { ok: false, error: "deletion_failed", status: 500 };
  }

  const check = checkRaw as AccountDeletionCheck | null;
  const walletForfeitAmount = Number(check?.wallet_forfeit_amount ?? 0);
  if (walletForfeitAmount > 0.005 && !params.confirmWalletForfeit) {
    return { ok: false, error: "wallet_forfeit_confirm_required", status: 409 };
  }

  if (!check?.ok) {
    return blockedDeletion(check?.reason);
  }

  const { data: anonymized, error: anonymizeError } = await params.supabaseAdmin.rpc(
    "anonymize_account",
    {
      p_user_id: params.userId,
      p_confirm_wallet_forfeit: params.confirmWalletForfeit === true,
    },
  );
  if (anonymizeError) {
    console.error("[account.delete] anonymize failed");
    if (anonymizeError.message?.includes("wallet_forfeit_confirm_required")) {
      return { ok: false, error: "wallet_forfeit_confirm_required", status: 409 };
    }
    if (anonymizeError.message?.includes("account_deletion_blocked")) {
      // Something changed after the check above: ask again for the reason.
      const { data } = await params.supabaseUser.rpc("account_deletion_check");
      const latest = data as AccountDeletionCheck | null;
      if (latest && !latest.ok) return blockedDeletion(latest.reason);
    }
    return { ok: false, error: "deletion_failed", status: 500 };
  }

  try {
    await removeAnonymizedStorageObjects(
      params.supabaseAdmin,
      await keepOwnStoragePaths(
        params.supabaseAdmin,
        params.userId,
        parseAnonymizeStoragePaths(anonymized),
      ),
    );
    await finalizeDeletedAuthUser(params.supabaseAdmin, params.userId);
    // Old email/phone also live in auth.identities and user metadata; leaving
    // them blocks re-signup with the same number and keeps the phone stored.
    const { error: scrubError } = await (
      params.supabaseAdmin.rpc as unknown as (
        fn: "scrub_deleted_auth_identities",
        args: { p_user_id: string },
      ) => Promise<{ error: unknown }>
    )("scrub_deleted_auth_identities", { p_user_id: params.userId });
    if (scrubError) throw scrubError;
  } catch {
    console.error("[account.delete] post-anonymize failed");
    return { ok: false, error: "deletion_failed", status: 500 };
  }

  // App Store 5.1.1(v): revoke the Sign in with Apple token once the account is
  // deleted. Best effort only: a failure is logged to admin monitoring inside
  // revokeAppleTokenForUser and never fails or interrupts the deletion.
  try {
    const { revokeAppleTokenForUser } = await import("@/lib/auth/appleSignInTokens.server");
    await revokeAppleTokenForUser({ admin: params.supabaseAdmin, userId: params.userId });
  } catch {
    console.error("[account.delete] apple token revoke step failed");
  }

  return { ok: true };
}
