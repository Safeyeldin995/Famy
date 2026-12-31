import { describe, expect, it, vi } from "vitest";
import { handleCloseOnlineSessionRoomPost } from "../closeRoomApi.server";
import { closeLessonRoom } from "../closeRoom.server";

describe("closeLessonRoom", () => {
  it("treats LiveKit not_found as a successful close", async () => {
    const rooms = {
      deleteRoom: vi.fn().mockRejectedValue({ code: "not_found" }),
    };
    expect(await closeLessonRoom("00000000-0000-0000-0000-000000000901", rooms as never)).toBe(
      "not_found",
    );
  });

  it("logs and returns failed on other errors", async () => {
    const rooms = {
      deleteRoom: vi.fn().mockRejectedValue(new Error("network down")),
    };
    expect(await closeLessonRoom("00000000-0000-0000-0000-000000000901", rooms as never)).toBe(
      "failed",
    );
  });
});

describe("handleCloseOnlineSessionRoomPost", () => {
  const bookingId = "00000000-0000-4000-8000-000000000001";
  const ticket = "00000000-0000-4000-8000-0000000000aa";

  it("rejects invalid bodies", async () => {
    const res = await handleCloseOnlineSessionRoomPost(
      { ticket: "nope", booking_id: bookingId },
      {
        claimTicket: { rpc: vi.fn() },
        isLiveKitConfigured: () => true,
        closeLessonRoom: vi.fn(),
      },
    );
    expect(res.status).toBe(400);
  });

  it("returns unauthorized when the ticket cannot be claimed", async () => {
    const res = await handleCloseOnlineSessionRoomPost(
      { ticket, booking_id: bookingId },
      {
        claimTicket: { rpc: vi.fn().mockResolvedValue({ data: false, error: null }) },
        isLiveKitConfigured: () => true,
        closeLessonRoom: vi.fn(),
      },
    );
    expect(res).toEqual({ status: 401, body: { ok: false, error: "unauthorized" } });
  });

  it("closes the room when the ticket is valid", async () => {
    const closeLessonRoom = vi.fn().mockResolvedValue("closed");
    const res = await handleCloseOnlineSessionRoomPost(
      { ticket, booking_id: bookingId },
      {
        claimTicket: { rpc: vi.fn().mockResolvedValue({ data: true, error: null }) },
        isLiveKitConfigured: () => true,
        closeLessonRoom,
      },
    );
    expect(res).toEqual({ status: 200, body: { ok: true, result: "closed" } });
    expect(closeLessonRoom).toHaveBeenCalledWith(bookingId);
  });
});
