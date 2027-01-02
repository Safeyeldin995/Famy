import { isPriceInRange } from "./priceOptions";

type TeachingRow = {
  service_id: string;
  status?: string | null;
  session_price?: number | null;
};

type ServiceBounds = {
  id: string;
  minimum_price?: number | null;
  maximum_price?: number | null;
};

/** Services with a teaching capability row waiting on admin (valid session price). */
export function pendingTeachingServiceIds(
  teaching: readonly TeachingRow[],
  services: readonly ServiceBounds[],
): Set<string> {
  return new Set(
    teaching
      .filter((row) => {
        const service = services.find((s) => s.id === row.service_id);
        return (
          row.status === "pending" &&
          !!service &&
          isPriceInRange(
            row.session_price,
            service.minimum_price ?? null,
            service.maximum_price ?? null,
          )
        );
      })
      .map((row) => row.service_id),
  );
}