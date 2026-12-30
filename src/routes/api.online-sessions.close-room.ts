import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isLiveKitConfigured } from "@/lib/livekit/config.server";
import { closeLessonRoom } from "@/lib/livekit/closeRoom.server";
import { createRoomServiceClient } from "@/lib/livekit/presencePoll.server";

const BodySchema = z.object({
  ticket: z.string().uuid(),
  booking_id: z.string().uuid(),
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const Route = createFileRoute("/api/online-sessions/close-room")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as unknown as {
          rpc: (
            fn: string,
            args?: Record<string, unknown>,
          ) => Promise<{ data: unknown; error: { message?: string } | null }>;
        };

        const claim = await admin.rpc("claim_online_session_room_close_ticket", {
          p_ticket: parsed.ticket,
          p_booking_id: parsed.booking_id,
        });
        if (claim.error) return json({ ok: false, error: "server_error" }, 500);
        if (claim.data !== true) return json({ ok: false, error: "unauthorized" }, 401);

        if (!isLiveKitConfigured()) {
          return json({ ok: true, result: "livekit_unconfigured" });
        }

        try {
          const rooms = createRoomServiceClient();
          const result = await closeLessonRoom(parsed.booking_id, rooms);
          return json({ ok: true, result });
        } catch (error) {
          const name = error instanceof Error ? error.name : "unknown";
          const message = error instanceof Error ? error.message.slice(0, 200) : "";
          console.error("[api.online-sessions.close-room] failed", name, message);
          return json({ ok: true, result: "failed" });
        }
      },
    },
  },
});