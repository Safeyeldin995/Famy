import { createFileRoute } from "@tanstack/react-router";
import { FamilyMembers } from "@/pages/family-members";

export const Route = createFileRoute("/family-members/")({ component: FamilyMembers });
