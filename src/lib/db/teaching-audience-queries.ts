/**
 * Languages (29 Nov 2026): a tutor says who they teach per language — kids,
 * adults or both (provider_teaching_capabilities.learner_audience).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { LearnerAudience } from "@/lib/tutoring/lessonServices";

// The generated Database types don't include this RPC yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (name: string, args?: Record<string, unknown>) => (supabase.rpc as any)(name, args);

export function useSetTeachingAudience() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { serviceId: string; subjectId: string; audience: LearnerAudience }) => {
      const { error } = await rpc("provider_set_teaching_audience", {
        p_service_id: input.serviceId,
        p_subject_id: input.subjectId,
        p_audience: input.audience,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-teaching-capabilities"] });
      qc.invalidateQueries({ queryKey: ["approved-teaching-capabilities"] });
      qc.invalidateQueries({ queryKey: ["approved-teaching-capabilities-many"] });
    },
  });
}
