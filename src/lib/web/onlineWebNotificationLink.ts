import { webPathForAppLink } from "./openInApp";

/**
 * Where a notification opens on the website. Notifications are written with app
 * deep links; see `webPathForAppLink` for how they map to website pages (#717).
 */
export function onlineWebNotificationHref(deepLink: string | null | undefined): string | null {
  return webPathForAppLink(deepLink);
}
