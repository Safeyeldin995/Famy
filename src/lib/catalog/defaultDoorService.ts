/**
 * Which service a door opens on when the customer has not picked one.
 *
 * The catalogue is sorted by name, so the first service is not always one anyone offers
 * nearby: the babysitting door opened on «ليوم كامل» while every sitter in the customer's
 * area offered hourly sitting, and the page then said the service had not reached them
 * (emulator run 46743075347). Open on the first service someone actually offers here;
 * fall back to the first service only when nobody offers any of them.
 */
export type DoorProviderRow = {
  services?: ReadonlyArray<{ service?: { id?: string | null } | null } | null> | null;
};

export function offeredServiceIds(rows: ReadonlyArray<DoorProviderRow> | null | undefined) {
  const ids = new Set<string>();
  for (const row of rows ?? []) {
    for (const s of row.services ?? []) {
      const id = s?.service?.id;
      if (id) ids.add(id);
    }
  }
  return ids;
}

export function defaultDoorServiceId(
  services: ReadonlyArray<{ id: string }> | null | undefined,
  rows: ReadonlyArray<DoorProviderRow> | null | undefined,
): string | null {
  if (!services?.length) return null;
  const offered = offeredServiceIds(rows);
  return (services.find((s) => offered.has(s.id)) ?? services[0]).id;
}
