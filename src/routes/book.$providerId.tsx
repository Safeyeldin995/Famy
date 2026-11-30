import { createFileRoute } from "@tanstack/react-router";
import { Book } from "@/pages/book.providerId";

export const Route = createFileRoute("/book/$providerId")({
  validateSearch: (search: Record<string, unknown>) => ({
    serviceId: typeof search.serviceId === "string" ? search.serviceId : undefined,
    capabilityId: typeof search.capabilityId === "string" ? search.capabilityId : undefined,
    rebookFrom: typeof search.rebookFrom === "string" ? search.rebookFrom : undefined,
  }),
  component: Book,
});
