import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { onlineLessonModificationClosed } from "@/lib/livekit/sessionAccess";

export function useOnlineLessonModificationClosedState(input: {
  bookingId: string;
  serviceMode?: string | null;
  status?: string | null;
  startAt: string;
  enabled?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const active =
    (input.enabled ?? true) &&
    input.serviceMode === "online" && String(input.status ?? "") === "confirmed";

  const serverQ = useQuery({
    enabled: active && !!input.bookingId,
    queryKey: ["online-lesson-modification-closed", input.bookingId],
    refetchInterval: active ? 20_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("online_lesson_modification_closed_for_party", {
        p_booking_id: input.bookingId,
      });
      if (error) throw error;
      return !!data;
    },
  });

  const closed =
    serverQ.data === true ||
    onlineLessonModificationClosed({
      serviceMode: input.serviceMode,
      status: input.status,
      startAt: input.startAt,
      now,
    });

  return { closed, isLoading: serverQ.isLoading && !closed };
}
