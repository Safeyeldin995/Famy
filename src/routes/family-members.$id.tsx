import { createFileRoute } from "@tanstack/react-router";
import { EditFamilyMember } from "@/pages/family-members.id";

export const Route = createFileRoute("/family-members/$id")({ component: EditFamilyMember });
