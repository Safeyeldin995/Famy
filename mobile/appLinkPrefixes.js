/** Canonical web host. The legacy Vercel host keeps opening the app for links already shared. */
const APP_LINK_HOST = "famyeg.com";
const APP_LINK_HOSTS = [APP_LINK_HOST, "famy-chi.vercel.app"];

/** Android intent-filter pathPrefix values (must end with / to avoid stealing /pay, /pro, etc.). */
const ANDROID_APP_LINK_PATH_PREFIXES = ["/booking/", "/online/lessons/", "/p/", "/provider/"];

function pathMatchesAndroidAppLinkPrefix(pathname) {
  return ANDROID_APP_LINK_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

module.exports = {
  APP_LINK_HOST,
  APP_LINK_HOSTS,
  ANDROID_APP_LINK_PATH_PREFIXES,
  pathMatchesAndroidAppLinkPrefix,
};