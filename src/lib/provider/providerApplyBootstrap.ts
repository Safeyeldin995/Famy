import { hasAnswer } from "../query/readPolicy";

/** Provider apply screen: block UI only until every core onboarding query has an answer. */
export function providerApplyBootstrapLoading(
  queries: ReadonlyArray<{ isSuccess: boolean; data?: unknown }>,
): boolean {
  return !queries.every(hasAnswer);
}
