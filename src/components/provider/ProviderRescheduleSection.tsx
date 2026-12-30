import type { ComponentProps } from "react";
import { RescheduleSection } from "@/components/famio/RescheduleSection";
import { useRescheduleRequests } from "@/lib/db/queries";

/** Providers only need this block when a request requires a response. */
export function ProviderRescheduleSection(
  props: Omit<ComponentProps<typeof RescheduleSection>, "viewer" | "compact">,
) {
  const { requestFormOpen, ...rest } = props;
  const requests = useRescheduleRequests(rest.bookingId);
  const pending = requests.data?.some((request) => request.status === "pending");
  if (!pending && !requestFormOpen) return null;
  return (
    <RescheduleSection
      {...rest}
      viewer="provider"
      requestFormOpen={requestFormOpen}
      compact={Boolean(pending) && !requestFormOpen}
    />
  );
}
