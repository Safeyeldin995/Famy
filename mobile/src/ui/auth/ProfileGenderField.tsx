import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { normalizeAvatarStyle, type AvatarStyle } from "@shared/avatar/avatarStyle";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/ui/Toast";
import { SignupGenderChoice } from "./SignupGenderChoice";

/**
 * «النوع» on the profile edit screens: shows the saved value and saves a new one at once
 * to `profiles.avatar_style` through the `profiles_self_update` policy (same write as sign-up).
 */
export function ProfileGenderField({ saved }: { saved: unknown }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<AvatarStyle | null>(null);
  const save = useMutation({
    mutationFn: async (value: AvatarStyle) => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("NOT_SIGNED_IN");
      const { error } = await supabase
        .from("profiles")
        .update({ avatar_style: value })
        .eq("id", user.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all(
        ["my-profile", "my-provider"].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  const current = picked ?? normalizeAvatarStyle(saved);
  return (
    <SignupGenderChoice
      value={current}
      disabled={save.isPending}
      onChange={(value) => {
        if (value === current) return;
        const previous = picked;
        setPicked(value);
        save.mutate(value, {
          onSuccess: () => toast.show(t("pro.common.saved")),
          onError: () => {
            setPicked(previous);
            toast.show(t("common.tryAgain"), "error");
          },
        });
      }}
    />
  );
}
