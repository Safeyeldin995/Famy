import { createFileRoute, redirect } from "@tanstack/react-router";

/** «حسابي» lives at /profile; /account is a friendly alias. */
export const Route = createFileRoute("/account/")({
  beforeLoad: () => {
    throw redirect({ to: "/profile", replace: true, statusCode: 302 });
  },
});
