import { CustomerPreview } from "./-customerPreview";
import { createFileRoute } from "@tanstack/react-router";
import { BookContent } from "@/pages/book.providerId";

export const Route = createFileRoute("/preview/book/$providerId")({
  validateSearch: (search: Record<string, unknown>) => ({
    serviceId: typeof search.serviceId === "string" ? search.serviceId : undefined,
    capabilityId: typeof search.capabilityId === "string" ? search.capabilityId : undefined,
  }),
  component: PreviewBook,
});

function PreviewBook() {
  const { providerId } = Route.useParams();
  const { serviceId, capabilityId } = Route.useSearch();
  return (
    <CustomerPreview>
      <BookContent
        providerId={providerId}
        searchServiceId={serviceId}
        searchCapabilityId={capabilityId}
      />
    </CustomerPreview>
  );
}
