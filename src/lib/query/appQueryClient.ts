import { QueryClient } from "@tanstack/react-query";
import { applyReadPolicy, readQueryDefaults } from "./readPolicy";

/** The website's React Query client: every read follows {@link applyReadPolicy}. */
export function createAppQueryClient(): QueryClient {
  return applyReadPolicy(new QueryClient({ defaultOptions: { queries: readQueryDefaults } }));
}
