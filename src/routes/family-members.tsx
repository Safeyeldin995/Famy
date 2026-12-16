import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/family-members")({
  component: FamilyMembersLayout,
});

function FamilyMembersLayout() {
  return <Outlet />;
}
