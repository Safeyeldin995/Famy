import { describe, expect, it, vi } from "vitest";
// @ts-expect-error plain .mjs module without types
import { changedFiles, redefinedFunctions } from "../checks/check-contract-coverage.mjs";

const fail = () => {
  throw new Error("fatal: bad revision");
};

describe("contract guard diff base", () => {
  it("diffs a pull request against the fetched base ref", () => {
    const calls: string[][] = [];
    const git = (args: string[]) => {
      calls.push(args);
      return args[0] === "diff" ? "supabase/migrations/x.sql\nsrc/a.ts" : "";
    };
    expect(changedFiles({ GITHUB_BASE_REF: "main", CI: "true" }, git)).toEqual(["supabase/migrations/x.sql", "src/a.ts"]);
    expect(calls[0]).toEqual(["fetch", "--quiet", "--depth=1", "origin", "main"]);
    expect(calls.at(-1)).toEqual(["diff", "--name-only", "--diff-filter=AMR", "FETCH_HEAD", "HEAD"]);
  });

  it("diffs a push against HEAD~1", () => {
    const git = (args: string[]) => (args[0] === "diff" ? "a.sql" : "");
    expect(changedFiles({ CI: "true" }, git)).toEqual(["a.sql"]);
  });

  it("fails in CI when the base cannot be resolved", () => {
    expect(() => changedFiles({ CI: "true" }, fail)).toThrow(/no diff base \(HEAD~1\).*fetch-depth/);
    expect(() => changedFiles({ CI: "true", GITHUB_BASE_REF: "main" }, fail)).toThrow(/origin\/main/);
  });

  it("only warns locally when the base cannot be resolved", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(changedFiles({}, fail)).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("detects CREATE, DROP and in-place regprocedure redefinitions", () => {
    expect(redefinedFunctions("CREATE OR REPLACE FUNCTION public.cancel_booking(")).toEqual(["cancel_booking"]);
    expect(redefinedFunctions("DROP FUNCTION IF EXISTS public.create_booking(uuid)")).toEqual(["create_booking"]);
    expect(redefinedFunctions("v := 'public.create_booking(uuid,uuid)'::regprocedure")).toEqual(["create_booking"]);
    expect(redefinedFunctions("SELECT public.cancel_booking(x)")).toEqual([]);
  });
});
