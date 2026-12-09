import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { isPreviewRoute } from "@/lib/preview/constants";

/** Query keys that hold the signed-in user's own `profiles` row. */
const OWN_PROFILE_KEYS = [["my-profile"], ["my-provider"]] as const;

/**
 * Saves the picture shown without a photo (`profiles.avatar_style`) through the
 * profiles_self_update RLS policy. Optimistic: the own-profile caches change at
 * once and roll back if the write fails.
 */
export function useUpdateAvatarStyle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (style: AvatarStyle) => {
      if (isPreviewRoute()) return;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { error } = await supabase
        .from("profiles")
        .update({ avatar_style: style })
        .eq("id", user.id);
      if (error) throw error;
    },
    onMutate: async (style: AvatarStyle) => {
      await Promise.all(OWN_PROFILE_KEYS.map((queryKey) => qc.cancelQueries({ queryKey })));
      const previous = OWN_PROFILE_KEYS.map((queryKey) => qc.getQueryData(queryKey));
      qc.setQueryData(["my-profile"], (old: Record<string, unknown> | null | undefined) =>
        old ? { ...old, avatar_style: style } : old,
      );
      qc.setQueryData(
        ["my-provider"],
        (old: { profile?: Record<string, unknown> | null } | null | undefined) =>
          old?.profile ? { ...old, profile: { ...old.profile, avatar_style: style } } : old,
      );
      return { previous };
    },
    onError: (_error, _style, context) => {
      context?.previous.forEach((data, index) => qc.setQueryData(OWN_PROFILE_KEYS[index], data));
    },
    onSettled: () => {
      if (isPreviewRoute()) return;
      for (const queryKey of OWN_PROFILE_KEYS) void qc.invalidateQueries({ queryKey });
    },
  });
}
