import { describe, expect, it } from "vitest";
import {
  onlineLessonProgressActiveIndex,
  onlineLessonProgressStepStates,
} from "../onlineLessonProgress";

describe("onlineLessonProgressActiveIndex", () => {
  it.each([
    [-1, -1],
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 2],
    [4, 3],
    [5, 3],
  ])("maps journey %i to compact step %i", (journey, step) => {
    expect(onlineLessonProgressActiveIndex(journey)).toBe(step);
  });
});

describe("onlineLessonProgressStepStates", () => {
  it("marks completed lessons with every step done", () => {
    expect(onlineLessonProgressStepStates(5)).toEqual(["done", "done", "done", "done"]);
  });

  it("highlights the current step for a pending request", () => {
    expect(onlineLessonProgressStepStates(0)).toEqual(["current", "upcoming", "upcoming", "upcoming"]);
  });

  it("shows checks on finished compact steps", () => {
    expect(onlineLessonProgressStepStates(2)).toEqual(["done", "done", "current", "upcoming"]);
  });
});