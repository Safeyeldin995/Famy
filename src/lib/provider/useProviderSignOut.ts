import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { customerPath } from "@/lib/preview/previewPath";

/** Same sign-out the provider profile uses: clear caches, sign out, go to the website home. */
export function useProviderSignOut() {
  const nav = useNavigate();
  const qc = useQueryClient();
  return async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    nav({ to: customerPath("/") as "/", replace: true });
  };
}

