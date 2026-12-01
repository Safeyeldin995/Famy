import type { OnlineSignInMethod } from "@/components/online/OnlineWebSignIn";

/** `/online/login?…` for a sign-in method, keeping the other search params. */
export function onlineLoginMethodHref(
  search: { returnTo?: string; as?: "tutor" },
  method: OnlineSignInMethod,
): string {
  const params = new URLSearchParams();
  if (search.returnTo) params.set("returnTo", search.returnTo);
  if (search.as) params.set("as", search.as);
  if (method === "email") params.set("method", "email");
  const query = params.toString();
  return query ? `/online/login?${query}` : "/online/login";
}
