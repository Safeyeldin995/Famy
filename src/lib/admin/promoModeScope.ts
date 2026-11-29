import type { ApplicableMode } from "@/lib/db/promo-codes-queries";
import { serviceAllowedForMode } from "@/lib/provider/applyWorkMode";

type PromoScopeRow = {
  online_allowed?: boolean | null;
  category?: { online_allowed?: boolean | null } | null;
};

/** Online-only promos can only target catalog entries that allow online lessons. */
export function promoRowFitsMode(row: PromoScopeRow, mode: ApplicableMode): boolean {
  if (mode !== "online") return true;
  if (row.category != null) return serviceAllowedForMode(row, "online");
  return row.online_allowed === true;
}
