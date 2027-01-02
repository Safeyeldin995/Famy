type RouterLike = {
  history: { back: () => void };
};

/** In-app back when history exists; otherwise a safe customer home route. */
export function goBackOrHome(
  router: RouterLike,
  navigate: (options: { to: string }) => void,
  fallbackTo = "/home",
) {
  if (typeof window !== "undefined" && window.history.length > 1) {
    router.history.back();
    return;
  }
  void navigate({ to: fallbackTo });
}