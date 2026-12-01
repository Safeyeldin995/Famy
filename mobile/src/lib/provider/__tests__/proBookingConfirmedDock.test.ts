import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const screenSource = readFileSync(
  join(import.meta.dirname, "../../../app/(provider)/pro-booking/[id].tsx"),
  "utf8",
);

describe("provider booking confirmed dock", () => {
  it("shows cancel for all confirmed bookings including online", () => {
    expect(screenSource).toMatch(
      /\{status === "confirmed" \? \(\s*<>[\s\S]*label=\{t\("pro\.booking\.cancelJob"\)\}/,
    );
    expect(screenSource).not.toMatch(
      /\{status === "confirmed" && !isOnline \? \([\s\S]*pro\.booking\.cancelJob/,
    );
  });

  it("keeps on-the-way hidden for online bookings", () => {
    expect(screenSource).toMatch(/\{!isOnline \? \([\s\S]*label=\{t\("pro\.booking\.steps\.onTheWay"\)\}/);
  });
});
