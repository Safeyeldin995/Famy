import { describe, expect, it } from "vitest";
import { rpcErrorKey } from "@shared/rpcErrorMessage";

describe("DeclineSheet cancel errors", () => {
  it("maps ONLINE_LESSON_MODIFICATION_CLOSED to the shared cancel copy key", () => {
    expect(
      rpcErrorKey({ message: "ONLINE_LESSON_MODIFICATION_CLOSED: locked" }),
    ).toBe("common.rpcErrors.onlineLessonModificationClosed");
  });
});