import { createFileRoute } from "@tanstack/react-router";
import { isLiveKitConfigured } from "@/lib/livekit/config.server";
import { closeLessonRoom } from "@/lib/livekit/closeRoom.server";
import { handleCloseOnlineSessionRoomPost } from "@/lib/livekit/closeRoomApi.server";
import { createRoomServiceClient } from "@/lib/livekit/presencePoll.server";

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
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as unknown as {
          rpc: (
            fn: string,
            args?: Record<string, unknown>,
          ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
        };
        let rooms: ReturnType<typeof createRoomServiceClient> | null = null;

        const outcome = await handleCloseOnlineSessionRoomPost(await request.json(), {
          claimTicket: {
            rpc: (fn, args) => Promise.resolve(admin.rpc(fn, args)),
          },
          isLiveKitConfigured,
          closeLessonRoom: async (bookingId) => {
            try {
              rooms ??= createRoomServiceClient();
              return await closeLessonRoom(bookingId, rooms);
            } catch (error) {
              const name = error instanceof Error ? error.name : "unknown";
              const message = error instanceof Error ? error.message.slice(0, 200) : "";
              console.error("[api.online-sessions.close-room] failed", name, message);
              return "failed";
            }
          },
        });
        return json(outcome.body, outcome.status);
      },
    },
  },
});
