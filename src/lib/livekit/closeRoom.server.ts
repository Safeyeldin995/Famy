import type { RoomServiceClient } from "livekit-server-sdk";
import { isRoomNotFoundError, lessonRoomName } from "@/lib/livekit/presencePoll.server";

export type CloseLessonRoomResult = "closed" | "not_found" | "failed";

export async function closeLessonRoom(
  bookingId: string,
  rooms: RoomServiceClient,
): Promise<CloseLessonRoomResult> {
  try {
    await rooms.deleteRoom(lessonRoomName(bookingId));
    return "closed";
  } catch (error) {
    if (isRoomNotFoundError(error)) return "not_found";
    const name = error instanceof Error ? error.name : "unknown";
    const message = error instanceof Error ? error.message.slice(0, 200) : "";
    console.error("[livekit.closeRoom] failed", bookingId, name, message);
    return "failed";
  }
}
