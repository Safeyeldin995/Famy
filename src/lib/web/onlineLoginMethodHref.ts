import type { OnlineSignInMethod } from "@/components/online/OnlineWebSignIn";

/**
 * `/online/login?…` for a sign-in method. Keeps every other query param from
 * the current URL (returnTo, as, lang, …) and only sets or drops `method`.
 */
export function onlineLoginMethodHref(currentSearch: string, method: OnlineSignInMethod): string {
  const params = new URLSearchParams(currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch);
  if (method === "email") params.set("method", "email");
  else params.delete("method");
  const query = params.toString();
  return query ? `/online/login?${query}` : "/online/login";
}
