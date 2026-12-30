import { z } from "zod";
import type { CloseLessonRoomResult } from "@/lib/livekit/closeRoom.server";

export const CloseRoomBodySchema = z.object({
  ticket: z.string().uuid(),
  booking_id: z.string().uuid(),
});

export type CloseRoomRpc = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

export type CloseRoomPostDeps = {
  claimTicket: CloseRoomRpc;
  isLiveKitConfigured: () => boolean;
  closeLessonRoom: (bookingId: string) => Promise<CloseLessonRoomResult>;
};

export async function handleCloseOnlineSessionRoomPost(
  rawBody: unknown,
  deps: CloseRoomPostDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  let parsed: z.infer<typeof CloseRoomBodySchema>;
  try {
    parsed = CloseRoomBodySchema.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, error: "invalid_request" } };
  }

  const claim = await deps.claimTicket.rpc("claim_online_session_room_close_ticket", {
    p_ticket: parsed.ticket,
    p_booking_id: parsed.booking_id,
  });
  if (claim.error) return { status: 500, body: { ok: false, error: "server_error" } };
  if (claim.data !== true) return { status: 401, body: { ok: false, error: "unauthorized" } };

  if (!deps.isLiveKitConfigured()) {
    return { status: 200, body: { ok: true, result: "livekit_unconfigured" } };
  }

  const result = await deps.closeLessonRoom(parsed.booking_id);
  return { status: 200, body: { ok: true, result } };
}