/** Columns every provider-price screen must load for `providerPriceUnit`. */
export const PROVIDER_PRICE_SERVICE_FIELD_NAMES = [
  "slug",
  "pricing_model",
  "duration_min",
  "fixed_start_time",
] as const;

export function expectProviderPriceFieldsInServiceSelect(select: string): void {
  for (const field of PROVIDER_PRICE_SERVICE_FIELD_NAMES) {
    if (!select.includes(field)) {
      throw new Error(`service select missing ${field}: ${select}`);
    }
  }
}