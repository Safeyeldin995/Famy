import { createFileRoute } from "@tanstack/react-router";
import { NewFamilyMember } from "@/pages/family-members.new";

export const Route = createFileRoute("/family-members/new")({ component: NewFamilyMember });
