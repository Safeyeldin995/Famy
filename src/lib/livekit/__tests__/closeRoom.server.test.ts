import { describe, expect, it, vi } from "vitest";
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