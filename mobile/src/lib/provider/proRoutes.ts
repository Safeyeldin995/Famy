/** Maps the web provider paths used by the shared home model to native routes. */
export function proWebPathToNative(path: string): string {
  const [base, query = ""] = path.split("?");
  if (base.startsWith("/pro/availability") || base.startsWith("/pro/setup/hours")) return "/schedule";
  if (base.startsWith("/pro/documents")) return "/pro-documents";
  if (base.startsWith("/pro/support")) return "/pro-help";
  if (base.startsWith("/pro/apply")) return "/pro-apply";
  if (base.startsWith("/pro/setup/subjects")) return "/pro-online-lessons";
  const setup = /^\/pro\/setup\/([a-z-]+)$/.exec(base);
  if (setup) return `/pro-setup/${setup[1]}`;
  if (base === "/pro/profile") return query.includes("page=") || query === "" ? "/pro-services" : "/dashboard";
  return "/dashboard";
}

export type ProNativeTab = "dashboard" | "jobs" | "earnings" | "pro-profile";
const TAB_BY_KEY = { dashboard: "dashboard", jobs: "jobs", earnings: "earnings", profile: "pro-profile" } as const;
export function proTabNames(keys: readonly (keyof typeof TAB_BY_KEY)[]): ProNativeTab[] {
  return keys.map((k) => TAB_BY_KEY[k]);
}
