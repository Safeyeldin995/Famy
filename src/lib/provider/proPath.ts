/** Customer-tab paths that should resolve to their Famy Pro equivalents. */
const PRO_ROUTE_ALIASES: Record<string, string> = {
  "/bookings": "/pro/bookings",
  "/notifications": "/pro/notifications",
  "/profile": "/pro/profile",
  "/notification-preferences": "/pro/notification-preferences",
};

/** Resolves customer-tab aliases to their Famy Pro paths. */
export function proPath(path: string) {
  return PRO_ROUTE_ALIASES[path] ?? path;
}
