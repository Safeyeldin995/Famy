import { supabase } from "./supabase";
import { signOutWithPushRevoke } from "./push";

/** Sign out; when the full sign-out fails (for example offline) clear the local session. */
export async function signOutOrClearLocal(): Promise<void> {
  try {
    const { error } = await signOutWithPushRevoke();
    if (!error) return;
  } catch {
    // Fall through to the local sign-out.
  }
  await supabase.auth.signOut({ scope: "local" });
}
