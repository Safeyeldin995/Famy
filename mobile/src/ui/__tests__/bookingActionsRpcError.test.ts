import { describe, expect, it, vi } from "vitest";
import { rpcErrorKey } from "@shared/rpcErrorMessage";

describe("BookingActions cancel errors", () => {
  it("maps ONLINE_LESSON_MODIFICATION_CLOSED to the Arabic cancel copy key", () => {
    expect(
      rpcErrorKey({ message: "ONLINE_LESSON_MODIFICATION_CLOSED: lesson started" }),
    ).toBe("common.rpcErrors.onlineLessonModificationClosed");
  });

  it("does not surface raw English database text", () => {
    const key = rpcErrorKey({
      message: "ONLINE_LESSON_MODIFICATION_CLOSED: The online lesson has started",
    });
    expect(key).not.toContain("online lesson");
    expect(key).toBe("common.rpcErrors.onlineLessonModificationClosed");
  });
});