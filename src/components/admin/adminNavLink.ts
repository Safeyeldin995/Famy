import type { AdminNavTab } from "./adminNavConfig";

/**
 * Router props for a nav destination. Two destinations can share a route and
 * differ only in `view`, so the router compares the search too when it marks a
 * link as current.
 */
export function adminNavLinkProps(tab: AdminNavTab) {
  return {
    to: tab.to as "/admin",
    search: { view: undefined, queue: undefined, ...tab.search } as never,
    activeOptions: { exact: true, includeSearch: true, explicitUndefined: true },
  };
}
